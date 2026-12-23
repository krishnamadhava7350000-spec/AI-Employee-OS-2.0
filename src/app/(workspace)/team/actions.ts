"use server";

import { cookies } from "next/headers";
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
import { isAppError } from "@/lib/errors";
import { logger } from "@/lib/logging/logger";
import { uuidSchema } from "@/lib/validation/chat";

const emailSchema = z.string().trim().toLowerCase().email().max(320);
const inviteRoleSchema = z.enum(["admin", "member"]);
const tokenSchema = z.string().trim().regex(/^[0-9a-f]{32,128}$/i);

export type InviteActionState = {
  error?: string;
  token?: string;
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

    logger.info("team.invitation_created", {
      organizationId: context.activeOrganization.id,
      invitationId: result.invitationId,
      role: role.data,
    });

    revalidatePath("/team");
    return {
      token: result.rawToken,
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

  const returnTo = field(formData, "returnTo") === "onboarding" ? "/onboarding" : "/team";
  const token = tokenSchema.safeParse(field(formData, "token"));
  if (!token.success) {
    redirect(`${returnTo}?error=${encodeURIComponent("Enter a valid invitation token.")}`);
  }

  let organizationId: string;
  try {
    organizationId = await acceptOrganizationInvitation(session.supabase, token.data);
  } catch (error) {
    const message = isAppError(error)
      ? error.publicMessage
      : "The invitation is invalid, expired, or belongs to a different email.";
    redirect(`${returnTo}?error=${encodeURIComponent(message.slice(0, 220))}`);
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
