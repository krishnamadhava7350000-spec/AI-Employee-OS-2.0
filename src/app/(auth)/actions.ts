"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { resendErrorCode, signUpErrorCode } from "@/lib/auth/errors";
import { ACTIVE_ORG_COOKIE, getSessionContext } from "@/lib/auth/session";
import { getSiteUrl, getSupabaseEnvStatus } from "@/lib/env";
import { logger } from "@/lib/logging/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  emailSchema,
  safeInternalPath,
  signInSchema,
  signUpSchema,
} from "@/lib/validation/org";

function loginErrorUrl(code: string, next: string): string {
  return `/login?error=${encodeURIComponent(code)}&next=${encodeURIComponent(next)}`;
}

async function resolveRequestOrigin(): Promise<string> {
  const configured = getSiteUrl();
  if (configured) return configured;

  const headerList = await headers();
  const origin = headerList.get("origin");
  if (origin) return origin;

  const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
  const protocol = headerList.get("x-forwarded-proto") ?? "http";
  return host ? `${protocol}://${host}` : "http://localhost:3000";
}

export async function signInAction(formData: FormData): Promise<void> {
  const next = safeInternalPath(
    typeof formData.get("next") === "string"
      ? String(formData.get("next"))
      : null,
    "/dashboard",
  );

  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) redirect(loginErrorUrl("invalid_input", next));

  if (!getSupabaseEnvStatus().configured) redirect("/setup");

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    const code =
      error.code === "email_not_confirmed"
        ? "email_not_confirmed"
        : error.code === "invalid_credentials"
          ? "invalid_credentials"
          : error.status === 429
            ? "rate_limited"
            : "sign_in_failed";

    logger.warn("auth.sign_in_failed", {
      code: error.code ?? "unknown",
      status: error.status,
    });
    redirect(loginErrorUrl(code, next));
  }

  logger.info("auth.signed_in");
  redirect(next);
}

export async function signUpAction(formData: FormData): Promise<void> {
  const parsed = signUpSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    const code =
      parsed.error.issues[0]?.path[0] === "confirmPassword"
        ? "password_mismatch"
        : "invalid_input";
    redirect(`/signup?error=${code}`);
  }

  if (!getSupabaseEnvStatus().configured) redirect("/setup");

  const origin = await resolveRequestOrigin();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      emailRedirectTo: `${origin}/auth/callback?next=/onboarding`,
    },
  });

  if (error) {
    logger.warn("auth.sign_up_failed", {
      code: error.code ?? "unknown",
      status: error.status,
    });
    redirect(`/signup?error=${signUpErrorCode(error)}`);
  }

  logger.info("auth.signed_up", { hasSession: Boolean(data.session) });

  if (!data.session) {
    // Email confirmation is enabled on the Supabase project. Supabase sends
    // nothing when the address is already registered, so the notice does not
    // promise that a new email went out.
    redirect("/login?notice=confirm_email");
  }

  redirect("/onboarding");
}

export async function resendConfirmationAction(
  formData: FormData,
): Promise<void> {
  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) redirect("/login?error=invalid_email");

  if (!getSupabaseEnvStatus().configured) redirect("/setup");

  const origin = await resolveRequestOrigin();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: parsed.data,
    options: {
      emailRedirectTo: `${origin}/auth/callback?next=/onboarding`,
    },
  });

  if (error) {
    logger.warn("auth.confirmation_resend_failed", {
      code: error.code ?? "unknown",
      status: error.status,
    });
    redirect(`/login?error=${resendErrorCode(error)}`);
  }

  logger.info("auth.confirmation_resent");
  redirect("/login?notice=confirmation_resent");
}

export async function signOutAction(): Promise<void> {
  if (getSupabaseEnvStatus().configured) {
    const session = await getSessionContext();
    if (session) {
      const { error } = await session.supabase.auth.signOut();
      if (error) logger.warn("auth.sign_out_failed", { code: error.code });
    }
  }

  const cookieStore = await cookies();
  cookieStore.delete(ACTIVE_ORG_COOKIE);
  redirect("/login?notice=signed_out");
}
