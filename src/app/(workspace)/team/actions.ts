"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isOrgRole } from "@/lib/auth/roles";
import {
  ACTIVE_ORG_COOKIE,
  ACTIVE_ORG_COOKIE_MAX_AGE,
  getSessionContext,
  requireOrganizationContext,
} from "@/lib/auth/session";
import {
  acceptOrganizationInvitation,
  createOrganizationInvitation,
  removeOrganizationMember,
  revokeOrganizationInvitation,
  updateOrganizationMemberRole,
} from "@/lib/data/orgs";
import {
  buildInvitationUrl,
  sendInvitationEmail,
  type InvitationEmailResult,
} from "@/lib/email/invite";
import { getSiteUrl } from "@/lib/env";
import { isAppError } from "@/lib/errors";
import { logger } from "@/lib/logging/logger";
import { uuidSchema } from "@/lib/validation/chat";

const emailSchema = z.string().trim().toLowerCase().email().max(320);
const inviteRoleSchema = z.enum(["admin", "member"]);
const tokenSchema = z.string().trim().regex(/^[0-9a-f]{32,128}$/i);

export type InviteActionState = {
  error?: string;
  token?: string;
  inviteUrl?: string;
  emailStatus?: "sent" | NonNullable<InvitationEmailResult["reason"]>;
  invitedEmail?: string;
  invitedRole?: "admin" | "member";
};

function field(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function teamRedirect(params: Record<string, string>): never {
  const search = new URLSearchParams(params);
  redirect(`/team?${search.toString()}`);
}

async function invitationOrigin(): Promise<string | undefined> {
  const configured = getSiteUrl();
  if (configured) return configured;

  const headerList = await headers();
  const origin = headerList.get("origin")?.trim();
  if (origin) return origin.replace(/\/+$/, "");

  const host =
    headerList.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    headerList.get("host");
  const protocol = headerList.get("x-forwarded-proto")?.split(",")[0]?.trim() || "http";
  return host ? `${protocol}://${host}` : undefined;
}

export async function inviteMemberAction(
  _prev: InviteActionState,
  formData: FormData,
): Promise<InviteActionState> {
  const context = await requireOrganizationContext();
  if (context.role !== "owner") {
    return { error: "Only workspace owners can send invitations." };
  }
  if (field(formData, "organizationId") !== context.activeOrganization.id) {
    return { error: "The active workspace changed. Reload and try again." };
  }

  const email = emailSchema.safeParse(field(formData, "email"));
  const role = inviteRoleSchema.safeParse(field(formData, "role"));
  if (!email.success) {
    return { error: "Enter a valid email address." };
  }
  if (!role.success) {
    return { error: "Invitations can only assign admin or member roles." };
  }

  try {
    const result = await createOrganizationInvitation(
      context.supabase,
      context.activeOrganization.id,
      { email: email.data, role: role.data },
    );

    let inviteUrl: string | undefined;
    try {
      const origin = await invitationOrigin();
      if (origin) inviteUrl = buildInvitationUrl(origin, result.rawToken);
    } catch {
      inviteUrl = undefined;
    }

    let emailStatus: "sent" | NonNullable<InvitationEmailResult["reason"]> = "not_configured";
    if (inviteUrl) {
      const delivery = await sendInvitationEmail({
        to: email.data,
        organizationName: context.activeOrganization.name,
        inviteUrl,
      });
      emailStatus = delivery.sent ? "sent" : (delivery.reason ?? "failed");
      if (!delivery.sent) {
        logger.warn("team.invitation_email_not_sent", {
          organizationId: context.activeOrganization.id,
          invitationId: result.invitationId,
          reason: delivery.reason ?? "failed",
        });
      }
    }

    logger.info("team.invitation_created", {
      organizationId: context.activeOrganization.id,
      invitationId: result.invitationId,
      role: role.data,
      emailStatus,
    });

    revalidatePath("/team");
    return {
      token: result.rawToken,
      inviteUrl,
      emailStatus,
      invitedEmail: email.data,
      invitedRole: role.data,
    };
  } catch (error) {
    return {
      error: isAppError(error)
        ? error.publicMessage
        : "Could not create the workspace invitation.",
    };
  }
}

export async function revokeInvitationAction(formData: FormData): Promise<void> {
  const context = await requireOrganizationContext();
  if (context.role !== "owner") {
    teamRedirect({ error: "Only workspace owners can revoke invitations." });
  }
  if (field(formData, "organizationId") !== context.activeOrganization.id) {
    teamRedirect({ error: "The active workspace changed. Reload and try again." });
  }
  const invitationId = uuidSchema.safeParse(field(formData, "invitationId"));
  if (!invitationId.success) {
    teamRedirect({ error: "Invalid invitation identifier." });
  }

  try {
    await revokeOrganizationInvitation(
      context.supabase,
      context.activeOrganization.id,
      invitationId.data,
    );
  } catch (error) {
    teamRedirect({
      error: isAppError(error) ? error.publicMessage : "Could not revoke the invitation.",
    });
  }

  revalidatePath("/team");
  teamRedirect({ saved: "revoked" });
}

export async function changeMemberRoleAction(formData: FormData): Promise<void> {
  const context = await requireOrganizationContext();
  if (context.role !== "owner") {
    teamRedirect({ error: "Only workspace owners can change member roles." });
  }
  if (field(formData, "organizationId") !== context.activeOrganization.id) {
    teamRedirect({ error: "The active workspace changed. Reload and try again." });
  }
  const userId = uuidSchema.safeParse(field(formData, "userId"));
  const roleValue = field(formData, "role");
  if (!userId.success || !isOrgRole(roleValue)) {
    teamRedirect({ error: "Invalid member or role selection." });
  }

  try {
    await updateOrganizationMemberRole(
      context.supabase,
      context.activeOrganization.id,
      userId.data,
      roleValue,
    );
  } catch (error) {
    teamRedirect({
      error: isAppError(error) ? error.publicMessage : "Could not update member role.",
    });
  }

  revalidatePath("/team");
  teamRedirect({ saved: "role" });
}

export async function removeMemberAction(formData: FormData): Promise<void> {
  const context = await requireOrganizationContext();
  if (context.role !== "owner") {
    teamRedirect({ error: "Only workspace owners can remove workspace members." });
  }
  if (field(formData, "organizationId") !== context.activeOrganization.id) {
    teamRedirect({ error: "The active workspace changed. Reload and try again." });
  }
  const userId = uuidSchema.safeParse(field(formData, "userId"));
  if (!userId.success) {
    teamRedirect({ error: "Invalid member identifier." });
  }

  try {
    await removeOrganizationMember(
      context.supabase,
      context.activeOrganization.id,
      userId.data,
    );
  } catch (error) {
    teamRedirect({
      error: isAppError(error) ? error.publicMessage : "Could not remove workspace member.",
    });
  }

  revalidatePath("/team");
  teamRedirect({ saved: "removed" });
}

export async function acceptInvitationAction(formData: FormData): Promise<void> {
  const session = await getSessionContext();
  if (!session) redirect("/login");

  const mode = field(formData, "returnTo");
  const returnTo = mode === "onboarding" ? "/onboarding" : mode === "invite" ? "/invite" : "/team";
  const rawToken = field(formData, "token");
  const notice = (message: string) => {
    const params = new URLSearchParams({ error: message.slice(0, 220) });
    if (mode === "invite" && tokenSchema.safeParse(rawToken).success) {
      params.set("token", rawToken.trim());
    }
    return `${returnTo}?${params.toString()}`;
  };
  const token = tokenSchema.safeParse(rawToken);
  if (!token.success) {
    redirect(notice("Enter a valid invitation token."));
  }

  let organizationId: string;
  try {
    organizationId = await acceptOrganizationInvitation(session.supabase, token.data);
  } catch (error) {
    const message = isAppError(error)
      ? error.publicMessage
      : "The invitation is invalid, expired, or belongs to a different email.";
    redirect(notice(message));
  }

  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_ORG_COOKIE, organizationId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ACTIVE_ORG_COOKIE_MAX_AGE,
  });

  revalidatePath("/team");
  revalidatePath("/dashboard");
  redirect(returnTo === "/onboarding" ? "/dashboard" : "/team?saved=joined");
}
