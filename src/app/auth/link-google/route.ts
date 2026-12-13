import { NextResponse, type NextRequest } from "next/server";
import { resolveAuthOrigin } from "@/lib/auth/origin";
import { getSessionContext } from "@/lib/auth/session";
import { getSupabaseEnvStatus } from "@/lib/env";
import { logger } from "@/lib/logging/logger";

export const dynamic = "force-dynamic";

/**
 * Links a Google identity to the signed-in account (Supabase manual linking).
 * The identity is attached to this user, so both sign-in methods keep opening
 * one workspace. Supabase requires the project's "Enable Manual Linking"
 * setting for this call.
 */
export async function GET(request: NextRequest) {
  const origin = resolveAuthOrigin(request.url, request.headers.get("host"));

  if (!getSupabaseEnvStatus().configured) {
    return NextResponse.redirect(new URL("/setup", origin));
  }

  const session = await getSessionContext();
  if (!session) {
    return NextResponse.redirect(
      new URL("/login?next=%2Fsettings", origin),
    );
  }

  const redirectTo = new URL("/auth/callback", origin);
  redirectTo.searchParams.set("next", "/settings?linked=google");

  const { data, error } = await session.supabase.auth.linkIdentity({
    provider: "google",
    options: { redirectTo: redirectTo.toString() },
  });

  if (error || !data.url) {
    logger.warn("auth.link_google_failed", {
      code: error?.code ?? "unknown",
      status: error?.status,
    });
    const reason =
      error?.code === "manual_linking_disabled"
        ? "linking_disabled"
        : "link_failed";
    return NextResponse.redirect(new URL(`/settings?error=${reason}`, origin));
  }

  return NextResponse.redirect(data.url);
}
