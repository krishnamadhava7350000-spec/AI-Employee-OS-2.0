import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getServerEnv } from "@/lib/env";

/**
 * Request-scoped Supabase client. It uses only the public anon key, so every
 * query remains subject to RLS. No service-role credential exists in this app.
 */
export async function createSupabaseServerClient(purpose?: "recovery") {
  const env = getServerEnv();
  const cookieStore = await cookies();

  return createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      ...(purpose === "recovery" && {
        cookieOptions: { name: "aeo-recovery", httpOnly: true, secure: process.env.NODE_ENV === "production" },
      }),
      cookies: {
        getAll: () => purpose === "recovery"
          ? cookieStore.getAll().filter(({ name }) => name.startsWith("aeo-recovery-") && name.includes("-code-verifier"))
          : cookieStore.getAll(),
        setAll: (cookiesToSet) => {
          try {
            for (const { name, value, options } of cookiesToSet) {
              // Recovery exchanges keep the session in this request only. Persist
              // just the PKCE verifier needed to use the link in its original browser.
              if (purpose === "recovery" && !name.includes("-code-verifier")) continue;
              cookieStore.set(name, value, options);
            }
          } catch {
            // Server Components cannot write cookies. Middleware refreshes the
            // session on navigation, so this is safe to ignore here.
          }
        },
      },
    },
  );
}
