export const ORG_ROLES = ["owner", "admin", "member"] as const;

export type OrgRole = (typeof ORG_ROLES)[number];

export function isOrgRole(value: unknown): value is OrgRole {
  return (
    typeof value === "string" && ORG_ROLES.includes(value as OrgRole)
  );
}

export function canManageOrganization(role: OrgRole): boolean {
  return role === "owner" || role === "admin";
}

export function canManageBilling(role: OrgRole): boolean {
  return role === "owner";
}

export function roleLabel(role: OrgRole): string {
  return role.charAt(0).toUpperCase() + role.slice(1);
}
