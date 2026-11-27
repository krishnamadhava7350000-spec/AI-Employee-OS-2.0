import { NextResponse } from "next/server";
import { logger } from "@/lib/logging/logger";
import { getProviderStatus, providerHealthStatus } from "@/lib/providers";
import { getSupabaseEnvStatus } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceClient, isServiceRoleConfigured } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

async function serviceRoleStatus() {
  if (!isServiceRoleConfigured()) return "not_configured";
  try {
    // An empty HEAD query verifies service access without exposing any rows.
    const { error, status } = await createSupabaseServiceClient().from("brain_actions")
      .select("id", { head: true }).limit(0).abortSignal(AbortSignal.timeout(5000));
    if (!error) return "reachable";
    return status === 401 || status === 403 ? "rejected" : "unreachable";
  } catch {
    return "unreachable";
  }
}

export async function GET() {
  const env = getSupabaseEnvStatus();
  const providers = providerHealthStatus(getProviderStatus().mode);

  if (!env.configured) {
    return NextResponse.json({
      status: "unconfigured",
      checks: { environment: "unconfigured", database: "not_checked", serviceRole: "not_checked", providers },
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

  const serviceRole = database === "reachable" ? await serviceRoleStatus() : "not_checked";
  const ready = database === "reachable" && serviceRole === "reachable" && providers !== "not_configured";
  return NextResponse.json({
    status: ready ? "ok" : "degraded",
    checks: { environment: "ok", database, serviceRole, providers },
  }, { status: ready ? 200 : 503 });
}
