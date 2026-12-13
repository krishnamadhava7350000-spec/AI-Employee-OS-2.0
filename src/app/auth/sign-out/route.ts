import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { resolveAuthOrigin } from "@/lib/auth/origin";
import { ACTIVE_ORG_COOKIE } from "@/lib/auth/session";
import { getSupabaseEnvStatus } from "@/lib/env";
import { logger } from "@/lib/logging/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const origin = resolveAuthOrigin(request.url, request.headers.get("host"));
  if (request.headers.get("origin") !== origin) return new Response(null, { status: 403 });

  const jar = await cookies();
  let revoked = false;
  try {
    if (getSupabaseEnvStatus().configured) {
      const client = await createSupabaseServerClient();
      const { error } = await client.auth.signOut();
      revoked = !error;
    }
  } catch {
    // Local removal must also run during network and identity outages.
  }
  if (!revoked) logger.warn("auth.remote_sign_out_unconfirmed");

  const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (configuredUrl && URL.canParse(configuredUrl)) {
    // This is the storage namespace used by the Supabase client on this host.
    const prefix = `sb-${new URL(configuredUrl).hostname.split(".")[0]}-auth-token`;
    for (const { name } of jar.getAll()) {
      if (name === prefix || name.startsWith(prefix + ".") || name.startsWith(prefix + "-")) jar.delete(name);
    }
  }
  jar.delete(ACTIVE_ORG_COOKIE);
  return NextResponse.redirect(new URL(revoked ? "/login?notice=signed_out" : "/login?notice=signed_out_locally", origin), 303);
}
