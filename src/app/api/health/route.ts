import { NextResponse } from "next/server";
import { logger } from "@/lib/logging/logger";
import { getProviderStatus, providerHealthStatus } from "@/lib/providers";
import { getSupabaseEnvStatus } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const env = getSupabaseEnvStatus();
  const providers = providerHealthStatus(getProviderStatus().mode);

  if (!env.configured) {
    return NextResponse.json(
      {
        status: "unconfigured",
        checks: {
          environment: "unconfigured",
          database: "not_checked",
          providers: providers,
        },
      },
      { status: 503 },
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("health_check");

    if (error || data !== true) {
      throw error ?? new Error("health_check returned unexpected data");
    }

    return NextResponse.json({
      status: "ok",
      checks: {
        environment: "ok",
        database: "reachable",
        providers: providers,
      },
    });
  } catch (error) {
    logger.error("health.database_check_failed", { error });
    return NextResponse.json(
      {
        status: "degraded",
        checks: {
          environment: "ok",
          database: "unreachable",
          providers: providers,
        },
      },
      { status: 503 },
    );
  }
}
