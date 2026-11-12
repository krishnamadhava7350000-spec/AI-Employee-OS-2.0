import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/env";
import { ConfigError } from "@/lib/errors";

let cached: SupabaseClient | undefined;

export function isServiceRoleConfigured(): boolean {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

/**
 * Server-only client for anonymous customer sessions and Brain persistence.
 * It bypasses RLS, so every query built on it must include an explicit
 * organization/employee scope. Never import this module from client code.
 */
export function createSupabaseServiceClient(): SupabaseClient {
  if (cached) return cached;

  const env = getServerEnv();
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    throw new ConfigError(
      "SUPABASE_SERVICE_ROLE_KEY is required for public chat and Brain execution",
      {
        publicMessage:
          "Public chat and AI employee conversations require the server-only Supabase service key.",
      },
    );
  }

  cached = createClient(env.NEXT_PUBLIC_SUPABASE_URL, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  return cached;
}

/** Tests only. */
export function resetServiceClient(): void {
  cached = undefined;
}
