export const moduleNames = {
  dashboard: "Overview",
  "workspace-map": "Workspace map",
  employees: "Employees",
  knowledge: "Knowledge",
  conversations: "Conversations",
  calls: "Calls",
  "follow-ups": "Follow-ups",
  leads: "Leads",
  campaigns: "Campaigns",
  analytics: "Analytics",
  team: "Team",
  settings: "Settings",
  billing: "Billing",
} as const;

export type WorkspaceModule = keyof typeof moduleNames;

export const dashboardKeys = ["employees", "knowledge", "conversations", "follow-ups"] as const;

export type WorkspaceNavDef = {
  id: WorkspaceModule;
  href: string;
  label: string;
  managersOnly?: boolean;
  billingOnly?: boolean;
};

export const WORKSPACE_NAV_DEFS: WorkspaceNavDef[] = [
  { id: "dashboard", href: "/dashboard", label: moduleNames["dashboard"] },
  { id: "workspace-map", href: "/workspace-map", label: moduleNames["workspace-map"] },
  { id: "employees", href: "/employees", label: moduleNames["employees"] },
  { id: "knowledge", href: "/knowledge", label: moduleNames["knowledge"] },
  { id: "conversations", href: "/conversations", label: moduleNames["conversations"] },
  { id: "calls", href: "/calls", label: moduleNames["calls"] },
  { id: "follow-ups", href: "/follow-ups", label: moduleNames["follow-ups"] },
  { id: "leads", href: "/leads", label: moduleNames["leads"], managersOnly: true },
  { id: "campaigns", href: "/campaigns", label: moduleNames["campaigns"], managersOnly: true },
  { id: "analytics", href: "/analytics", label: moduleNames["analytics"], managersOnly: true },
  { id: "billing", href: "/billing", label: moduleNames["billing"], billingOnly: true },
  { id: "team", href: "/team", label: moduleNames["team"] },
  { id: "settings", href: "/settings", label: moduleNames["settings"] },
];

export function visibleWorkspaceModules(canManage: boolean, canBill: boolean) {
  return WORKSPACE_NAV_DEFS.filter(
    (item) => (!item.managersOnly || canManage) && (!item.billingOnly || canBill),
  );
}

export const WORKSPACE_NAV_GROUPS: { id: string; label?: string; modules: WorkspaceModule[] }[] = [
  { id: "home", modules: ["dashboard", "workspace-map"] },
  { id: "build", label: "Build", modules: ["employees", "knowledge"] },
  { id: "run", label: "Run", modules: ["conversations", "calls", "follow-ups"] },
  { id: "grow", label: "Grow", modules: ["leads", "campaigns"] },
  { id: "money", label: "Money", modules: ["analytics", "billing"] },
  { id: "admin", label: "Admin", modules: ["team", "settings"] },
];

export function groupedWorkspaceModules(canManage: boolean, canBill: boolean) {
  const visible = visibleWorkspaceModules(canManage, canBill);
  return WORKSPACE_NAV_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    items: visible.filter((item) => group.modules.includes(item.id)),
  })).filter((group) => group.items.length > 0);
}

export function workspaceMapDestinationModules(canManage: boolean, canBill: boolean) {
  return visibleWorkspaceModules(canManage, canBill).filter((item) => item.id !== "workspace-map");
}

export function moduleFromPath(path: string): WorkspaceModule {
  const section = path.split("/")[1];
  return section && Object.hasOwn(moduleNames, section) ? section as WorkspaceModule : "dashboard";
}
