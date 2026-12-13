"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { RECOVERY_COOKIE, RECOVERY_PATH, recoveryProof } from "@/lib/auth/recovery";
import { getSiteUrl, getSupabaseEnvStatus } from "@/lib/env";
import { logger } from "@/lib/logging/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { emailSchema, passwordSchema } from "@/lib/validation/org";

export async function requestPasswordReset(form: FormData): Promise<void> {
  const email = emailSchema.safeParse(form.get("email"));
  if (!email.success) redirect("/forgot-password?error=email");
  if (!getSupabaseEnvStatus().configured) redirect("/setup");
  const origin = getSiteUrl() ?? (process.env.NODE_ENV !== "production" ? (await headers()).get("origin") : undefined);
  if (!origin) redirect("/forgot-password?error=unavailable");

  try {
    const client = await createSupabaseServerClient("recovery");
    const { error } = await client.auth.resetPasswordForEmail(email.data, {
      redirectTo: new URL("/auth/recovery", origin).href,
    });
    if (error) logger.warn("auth.password_recovery_request_failed", { code: error.code });
  } catch {
    logger.warn("auth.password_recovery_request_failed");
  }
  // Every syntactically valid address gets the same public acknowledgement.
  redirect("/forgot-password?notice=sent");
}

export async function updateRecoveredPassword(form: FormData): Promise<void> {
  const jar = await cookies();
  const stored = jar.get(RECOVERY_COOKIE)?.value;
  if (!stored) redirect("/forgot-password?error=link");
  const [code, flowId] = stored.split(".");
  if (recoveryProof(code ?? null, flowId ?? null) !== stored) redirect("/forgot-password?error=link");

  const password = passwordSchema.safeParse(form.get("password"));
  if (!password.success || password.data !== form.get("confirmPassword")) {
    redirect("/reset-password?error=password");
  }
  if (!getSupabaseEnvStatus().configured) redirect("/setup");
  jar.set(RECOVERY_COOKIE, "", { maxAge: 0, path: RECOVERY_PATH });

  let updated = false;
  try {
    const client = await createSupabaseServerClient("recovery");
    const { data, error } = await client.auth.exchangeCodeForSession(code!, flowId ? { flowId } : undefined);
    // The SDK includes the originating PKCE flow type in the exchange result.
    if (!error && data.user && "redirectType" in data && data.redirectType === "recovery") {
      const result = await client.auth.updateUser({ password: password.data });
      updated = !result.error;
    }
  } catch {
    logger.warn("auth.password_recovery_update_failed");
  }
  redirect(updated ? "/login?notice=password_updated" : "/forgot-password?error=link");
}
