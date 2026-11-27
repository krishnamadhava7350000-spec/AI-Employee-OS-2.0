"use server";

import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  ACTIVE_ORG_COOKIE,
  ACTIVE_ORG_COOKIE_MAX_AGE,
  getSessionContext,
} from "@/lib/auth/session";
import {
  createOrganization,
  listMemberships,
} from "@/lib/data/orgs";
import { isAppError } from "@/lib/errors";
import { logger } from "@/lib/logging/logger";
import {
  createOrgSchema,
  slugifyOrgName,
  withSlugSuffix,
} from "@/lib/validation/org";

export async function createOrganizationAction(formData: FormData): Promise<void> {
  const session = await getSessionContext();
  if (!session) redirect("/login");

  const parsed = createOrgSchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) redirect("/onboarding?error=invalid_name");

  const existing = await listMemberships(session.supabase, session.user.id);
  if (existing.length > 0) redirect("/dashboard");

  const base = slugifyOrgName(parsed.data.name);
  let organizationId: string | undefined;

  for (let attempt = 0; attempt < 4 && !organizationId; attempt += 1) {
    const slug =
      attempt === 0 ? base : withSlugSuffix(base, randomUUID().slice(0, 6));

    try {
      organizationId = await createOrganization(session.supabase, {
        name: parsed.data.name,
        slug,
      });
    } catch (error) {
      if (isAppError(error) && error.code === "conflict") {
        continue;
      }
      logger.error("organization.create_failed", {
        userId: session.user.id,
        error,
      });
      redirect("/onboarding?error=create_failed");
    }
  }

  if (!organizationId) {
    logger.error("organization.create_slug_conflict", {
      userId: session.user.id,
    });
    redirect("/onboarding?error=slug_conflict");
  }

  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_ORG_COOKIE, organizationId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ACTIVE_ORG_COOKIE_MAX_AGE,
  });

  logger.info("organization.created", {
    organizationId,
    userId: session.user.id,
  });

  revalidatePath("/dashboard");
  redirect("/dashboard");
}
