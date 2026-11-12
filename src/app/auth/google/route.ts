import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseEnvStatus } from "@/lib/env";
import { logger } from "@/lib/logging/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Starts the Google OAuth flow. The request origin is used so local
 * development returns to localhost instead of a configured production site.
 * Supabase stores the PKCE verifier in a cookie and appends it to this
 * redirect; /auth/callback exchanges the returned code for a session.
 */
export async function GET(request: NextRequest) {
  const { origin } = new URL(request.url);

  if (!getSupabaseEnvStatus().configured) {
    return NextResponse.redirect(new URL("/setup", origin));
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/auth/callback?next=/onboarding`,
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
