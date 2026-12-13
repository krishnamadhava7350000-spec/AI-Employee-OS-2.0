import { NextResponse, type NextRequest } from "next/server";
import { resolveAuthOrigin } from "@/lib/auth/origin";
import { getSupabaseEnvStatus } from "@/lib/env";
import { logger } from "@/lib/logging/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { safeInternalPath } from "@/lib/validation/org";

export const dynamic = "force-dynamic";

/**
 * Start Google OAuth on the canonical production origin or the current
 * development preview. Supabase stores a PKCE verifier in a cookie, and
 * /auth/callback exchanges the returned code for a session.
 */
export async function GET(request: NextRequest) {
  const origin = resolveAuthOrigin(request.url, request.headers.get("host"));

  if (!getSupabaseEnvStatus().configured) {
    return NextResponse.redirect(new URL("/setup", origin));
  }

  const next = safeInternalPath(new URL(request.url).searchParams.get("next"), "/onboarding");
  const callback = new URL("/auth/callback", origin);
  callback.searchParams.set("next", next);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: callback.href,
    },
  });

  if (error || !data.url) {
    logger.warn("auth.oauth_start_failed", {
      code: error?.code ?? "unknown",
      status: error?.status,
    });
    return NextResponse.redirect(new URL("/login?error=oauth_failed", origin));
  }

  return NextResponse.redirect(data.url);
}
