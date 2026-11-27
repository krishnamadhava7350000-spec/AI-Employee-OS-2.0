"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  ACTIVE_ORG_COOKIE,
  ACTIVE_ORG_COOKIE_MAX_AGE,
  getSessionContext,
  requireOrganizationContext,
} from "@/lib/auth/session";
import { canManageOrganization } from "@/lib/auth/roles";
import { listMemberships, updateOrganizationName } from "@/lib/data/orgs";
import { isAppError } from "@/lib/errors";
import { logger } from "@/lib/logging/logger";
import { createOrgSchema } from "@/lib/validation/org";

export async function setWorkspaceThemeAction(formData: FormData): Promise<void> {
  const theme = formData.get("theme");
  if (theme !== "light" && theme !== "dark") return;
  const cookieStore = await cookies();
  cookieStore.set("aios-workspace-theme", theme, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

export async function switchOrganizationAction(
  formData: FormData,
): Promise<void> {
  const session = await getSessionContext();
  if (!session) redirect("/login");

  const organizationId = String(formData.get("organizationId") ?? "");
  const memberships = await listMemberships(session.supabase, session.user.id);
  const membership = memberships.find(
    (item) => item.organization.id === organizationId,
  );

  if (!membership) {
    logger.warn("organization.switch_denied", {
      userId: session.user.id,
      organizationId,
    });
    redirect("/dashboard?error=forbidden");
  }

  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_ORG_COOKIE, membership.organization.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ACTIVE_ORG_COOKIE_MAX_AGE,
  });

  redirect("/dashboard");
}

export async function updateOrganizationAction(
  formData: FormData,
): Promise<void> {
  const context = await requireOrganizationContext();

  if (!canManageOrganization(context.role)) {
    logger.warn("organization.update_denied", {
      userId: context.user.id,
      organizationId: context.activeOrganization.id,
      role: context.role,
    });
    redirect("/settings?error=forbidden");
  }

  const parsed = createOrgSchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) redirect("/settings?error=invalid_name");

  try {
    await updateOrganizationName(
      context.supabase,
      context.activeOrganization.id,
      parsed.data.name,
    );
  } catch (error) {
    logger.error("organization.update_failed", {
      userId: context.user.id,
      organizationId: context.activeOrganization.id,
      error,
    });
    redirect(
      `/settings?error=${
        isAppError(error) && error.code === "forbidden"
          ? "forbidden"
          : "update_failed"
      }`,
    );
  }

  logger.info("organization.updated", {
    userId: context.user.id,
    organizationId: context.activeOrganization.id,
  });

  revalidatePath("/settings");
  revalidatePath("/dashboard");
  revalidatePath("/team");
  redirect("/settings?saved=1");
}
