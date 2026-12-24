import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServiceClient, isServiceRoleConfigured } from "@/lib/supabase/service";

export type InvitationEmailResult = {
  sent: boolean;
  reason?: "not_configured" | "failed" | "already_registered" | "rate_limited";
};

export function buildInvitationUrl(origin: string, rawToken: string): string {
  const url = new URL("/invite", origin);
  url.searchParams.set("token", rawToken);
  return url.toString();
}

function mapInviteError(error: {
  code?: string;
  status?: number;
  message?: string;
}): NonNullable<InvitationEmailResult["reason"]> {
  const code = error.code?.toLowerCase() ?? "";
  const message = error.message?.toLowerCase() ?? "";
  if (error.status === 429 || code.includes("rate_limit")) return "rate_limited";
  if (
    code === "user_already_exists" ||
    code === "email_exists" ||
    message.includes("already been registered") ||
    message.includes("already exists")
  ) {
    return "already_registered";
  }
  return "failed";
}

/**
 * Sends the invitation through Supabase Auth's existing email delivery
 * (admin invite). The caller keeps the created workspace invitation and shows
 * a copyable link when email is not configured, fails, or the address already
 * has an auth account.
 */
export async function sendInvitationEmail(
  input: { to: string; inviteUrl: string; organizationName: string },
  options: { supabase?: Pick<SupabaseClient, "auth"> } = {},
): Promise<InvitationEmailResult> {
  if (!options.supabase && !isServiceRoleConfigured()) {
    return { sent: false, reason: "not_configured" };
  }

  try {
    const supabase = options.supabase ?? createSupabaseServiceClient();
    const { error } = await supabase.auth.admin.inviteUserByEmail(input.to, {
      redirectTo: input.inviteUrl,
      data: { invited_organization: input.organizationName },
    });
    if (!error) return { sent: true };
    return { sent: false, reason: mapInviteError(error) };
  } catch {
    return { sent: false, reason: "failed" };
  }
}
