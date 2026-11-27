import "server-only";

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSupabaseEnvStatus } from "@/lib/env";
import {
  listMemberships,
  type MembershipSummary,
  type OrganizationRecord,
} from "@/lib/data/orgs";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { OrgRole } from "@/lib/auth/roles";

export const ACTIVE_ORG_COOKIE = "aeo_org";
export const ACTIVE_ORG_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

export type SessionContext = {
  supabase: SupabaseClient;
  user: User;
};

export type OrganizationContext = SessionContext & {
  memberships: MembershipSummary[];
  activeOrganization: OrganizationRecord;
  role: OrgRole;
  activeMembershipId: string;
};

/**
 * Resolves the authenticated user with Supabase's authoritative check. The
 * cookie alone is never trusted for identity.
 */
export async function getSessionContext(): Promise<SessionContext | null> {
  if (!getSupabaseEnvStatus().configured) return null;

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) return null;
  return { supabase, user };
}

export async function requireSessionContext(): Promise<SessionContext> {
  const session = await getSessionContext();
  if (!session) redirect("/login");
  return session;
}

/**
 * Returns tenant context only when the caller is an authenticated member of at
 * least one organization. The active org comes from a cookie but is validated
 * against the user's own membership rows, not trusted as an id.
 */
export async function getOrganizationContext(): Promise<OrganizationContext | null> {
  const session = await getSessionContext();
  if (!session) return null;

  const memberships = await listMemberships(session.supabase, session.user.id);
  if (memberships.length === 0) return null;

  const cookieStore = await cookies();
  const preferredId = cookieStore.get(ACTIVE_ORG_COOKIE)?.value;
  const active =
    (preferredId
      ? memberships.find((item) => item.organization.id === preferredId)
      : undefined) ?? memberships[0];

  if (!active) return null;

  return {
    ...session,
    memberships,
    activeOrganization: active.organization,
    role: active.role,
    activeMembershipId: active.membershipId,
  };
}

export async function requireOrganizationContext(): Promise<OrganizationContext> {
  if (!getSupabaseEnvStatus().configured) redirect("/setup");
  const context = await getOrganizationContext();
  if (!context) {
    const session = await getSessionContext();
    if (!session) redirect("/login");
    redirect("/onboarding");
  }
  return context;
}
