import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { callbackErrorCode } from "@/lib/auth/errors";
import { resolveAuthOrigin } from "@/lib/auth/origin";
import { listMemberships } from "@/lib/data/orgs";
import { getSupabaseEnvStatus } from "@/lib/env";
import { logger } from "@/lib/logging/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { safeInternalPath } from "@/lib/validation/org";

export const dynamic = "force-dynamic";

/**
 * Signing in with Google and with a password for the same address resolve to
 * one Supabase user, so both open the same workspace. An account that already
 * has a membership is sent to its workspace and never sees onboarding.
 */
async function landingPath(
  supabase: SupabaseClient,
  userId: string,
  next: string,
): Promise<string> {
  try {
    const memberships = await listMemberships(supabase, userId);
    if (memberships.length === 0) {
      return next.startsWith("/invite") ? next : "/onboarding";
    }
    if (next !== "/onboarding") return next;

    const active = memberships[0]?.organization;
    logger.info("auth.landed_in_existing_workspace", {
      organizationId: active?.id ?? "unknown",
      membershipCount: memberships.length,
    });
    return "/dashboard";
  } catch (error) {
    // The onboarding page repeats this check, so falling back there cannot
    // create a second workspace even if the lookup fails here.
    logger.warn("auth.membership_lookup_failed", { error });
    return next;
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const origin = resolveAuthOrigin(request.url, request.headers.get("host"));
  const code = searchParams.get("code");
  const next = safeInternalPath(searchParams.get("next"), "/dashboard");
  const oauthError = searchParams.get("error");
  const oauthErrorCode = searchParams.get("error_code");

  if (!getSupabaseEnvStatus().configured) {
    return NextResponse.redirect(new URL("/setup", origin));
  }

  // Supabase redirects here with error/error_code when verification fails.
  // Report the actual cause instead of a generic failure.
  if (oauthError) {
    const reason = callbackErrorCode(oauthError, oauthErrorCode);
    logger.warn("auth.callback_error", {
      error: oauthError,
      errorCode: oauthErrorCode ?? "unknown",
      reason,
    });
    // Identity linking starts from Settings and belongs back there.
    const page = next.startsWith("/settings") ? "/settings" : "/login";
    return NextResponse.redirect(new URL(`${page}?error=${reason}`, origin));
  }

  if (code) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code,
      searchParams.has("sb_flow_id") ? { flowId: searchParams.get("sb_flow_id")! } : undefined);
    if (!error && data.user) {
      return NextResponse.redirect(
        new URL(await landingPath(supabase, data.user.id, next), origin),
      );
    }
    logger.warn("auth.callback_failed", { code: error?.code ?? "missing_user" });
  }

  return NextResponse.redirect(
    new URL("/login?error=callback_failed", origin),
  );
}
