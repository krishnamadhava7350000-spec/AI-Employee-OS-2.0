import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/logging/logger";
import { getProviderStatus, providerHealthStatus } from "@/lib/providers";
import { getSupabaseEnvStatus } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceClient, isServiceRoleConfigured } from "@/lib/supabase/service";

import { trustedIpSaltReady } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

async function schemaStatus(client: SupabaseClient) {
  try {
    const { data, error } = await client.rpc("launch_readiness_employee_brief").abortSignal(AbortSignal.timeout(5000));
    if (error) return error.code === "PGRST202" || error.code === "42883" ? "incomplete" : "unreachable";
    return data === true ? "ready" : "incomplete";
  } catch {
    return "unreachable";
  }
}

async function serviceChecks() {
  const notChecked = "not_checked";
  if (!isServiceRoleConfigured()) return { serviceRole: "not_configured", schema: notChecked };
  try {
    // An empty HEAD query verifies service access without exposing any rows.
    const client = createSupabaseServiceClient();
    const { error, status } = await client.from("brain_actions")
      .select("id", { head: true }).limit(0).abortSignal(AbortSignal.timeout(5000));
    if (!error) return { serviceRole: "reachable", schema: await schemaStatus(client) };
    return { serviceRole: status === 401 || status === 403 ? "rejected" : "unreachable", schema: notChecked };
  } catch {
    return { serviceRole: "unreachable", schema: notChecked };
  }
}

export async function GET() {
  const env = getSupabaseEnvStatus();
  const provider = getProviderStatus();
  const providers = providerHealthStatus(provider.mode);
  const knowledgeIndexing = provider.indexingAllowed ? "available" : "disabled";

  if (!env.configured) {
    return NextResponse.json({
      status: "unconfigured",
      checks: { environment: "unconfigured", database: "not_checked", serviceRole: "not_checked", schema: "not_checked", providers, knowledgeIndexing },
    }, { status: 503 });
  }

  let database = "unreachable";
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("health_check").abortSignal(AbortSignal.timeout(5000));
    if (error || data !== true) throw error ?? new Error("health_check returned unexpected data");
    database = "reachable";
  } catch (error) {
    logger.error("health.database_check_failed", { error });
  }

  const { serviceRole, schema } = database === "reachable" ? await serviceChecks()
    : { serviceRole: "not_checked", schema: "not_checked" };
  const chatIpReady = trustedIpSaltReady();
  const ready = chatIpReady && database === "reachable" && serviceRole === "reachable" && schema === "ready" && providers !== "not_configured";
  return NextResponse.json({
    status: ready ? "ok" : "degraded",
    checks: { environment: chatIpReady ? "ok" : "invalid_chat_ip_config", database, serviceRole, schema, providers, knowledgeIndexing },
  }, { status: ready ? 200 : 503 });
}
