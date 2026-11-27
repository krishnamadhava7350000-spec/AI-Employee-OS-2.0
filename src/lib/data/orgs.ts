import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/errors";
import { isOrgRole, type OrgRole } from "@/lib/auth/roles";

export type OrganizationRecord = {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
};

export type MembershipSummary = {
  membershipId: string;
  role: OrgRole;
  organization: OrganizationRecord;
  joinedAt: string;
};

export type OrgMember = {
  user_id: string;
  email: string;
  role: OrgRole;
  joined_at: string;
};

type MembershipRow = {
  id: string;
  role: unknown;
  created_at: string;
  organizations:
    | { id: string; name: string; slug: string; created_at: string }
    | { id: string; name: string; slug: string; created_at: string }[]
    | null;
};

function dbError(
  message: string,
  cause: unknown,
  code: "internal" | "forbidden" | "conflict" = "internal",
): AppError {
  return new AppError(code, message, { cause });
}

export async function listMemberships(
  supabase: SupabaseClient,
  userId: string,
): Promise<MembershipSummary[]> {
  const { data, error } = await supabase
    .from("memberships")
    .select(
      "id, role, created_at, organizations!inner(id, name, slug, created_at)",
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: true });

  if (error) throw dbError("Failed to load memberships", error);

  return ((data ?? []) as unknown as MembershipRow[]).flatMap((row) => {
    const organization = Array.isArray(row.organizations)
      ? row.organizations[0]
      : row.organizations;

    if (!organization || !isOrgRole(row.role)) return [];

    return [
      {
        membershipId: row.id,
        role: row.role,
        joinedAt: row.created_at,
        organization: {
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          createdAt: organization.created_at,
        },
      },
    ];
  });
}

export async function getOrganizationName(
  supabase: SupabaseClient,
  organizationId: string,
): Promise<string> {
  const { data, error } = await supabase
    .from("organizations")
    .select("name")
    .eq("id", organizationId)
    .maybeSingle();

  if (error) throw dbError("Failed to load organization name", error);
  return data?.name ? String(data.name) : "This business";
}

export async function getOrganizationMemberCount(
  supabase: SupabaseClient,
  organizationId: string,
): Promise<number> {
  const { count, error } = await supabase
    .from("memberships")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId);

  if (error) throw dbError("Failed to count members", error);
  return count ?? 0;
}

export async function listOrganizationMembers(
  supabase: SupabaseClient,
  organizationId: string,
): Promise<OrgMember[]> {
  const { data, error } = await supabase.rpc("list_org_members", {
    p_org: organizationId,
  });

  if (error) throw dbError("Failed to load members", error);

  return ((data ?? []) as OrgMember[]).filter((member) =>
    isOrgRole(member.role),
  );
}

export async function createOrganization(
  supabase: SupabaseClient,
  input: { name: string; slug: string },
): Promise<string> {
  const { data, error } = await supabase.rpc("create_organization", {
    p_name: input.name,
    p_slug: input.slug,
  });

  if (error) {
    if (error.code === "23505") {
      throw dbError("Slug already taken", error, "conflict");
    }
    if (error.code === "42501") {
      throw dbError("Not allowed to create an organization", error, "forbidden");
    }
    if (error.code === "28000") {
      throw new AppError("unauthenticated", "Not signed in", { cause: error });
    }
    throw dbError("Failed to create organization", error);
  }

  if (typeof data !== "string") {
    throw new AppError("internal", "Organization creation returned no id");
  }
  return data;
}

export async function updateOrganizationName(
  supabase: SupabaseClient,
  organizationId: string,
  name: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("organizations")
    .update({ name })
    .eq("id", organizationId)
    .select("id")
    .maybeSingle();

  if (error) {
    if (error.code === "42501") {
      throw dbError("Not allowed to update this organization", error, "forbidden");
    }
    throw dbError("Failed to update organization", error);
  }

  // RLS can silently filter the row, so verify the write actually happened.
  if (!data?.id) {
    throw new AppError(
      "forbidden",
      "Update affected no rows (RLS denied or organization missing)",
    );
  }
}
