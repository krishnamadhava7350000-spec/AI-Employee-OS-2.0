import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicConfig } from "@/lib/env";

export type RefreshedSession = {
  response: NextResponse;
  user: User | null;
};

/**
 * Refreshes the Supabase auth cookie. Authorization decisions are still made
 * server-side on every page/action; middleware is not a security boundary.
 */
export async function refreshSession(
  request: NextRequest,
  requestHeaders: Headers,
): Promise<RefreshedSession> {
  const config = getSupabasePublicConfig();
  let response = NextResponse.next({ request: { headers: requestHeaders } });

  if (!config) return { response, user: null };

  const supabase = createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        requestHeaders.set("cookie", request.headers.get("cookie") ?? "");
        response = NextResponse.next({ request: { headers: requestHeaders } });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  return { response, user };
}
