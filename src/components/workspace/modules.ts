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

export function moduleFromPath(path: string): WorkspaceModule {
  const section = path.split("/")[1];
  return section && Object.hasOwn(moduleNames, section) ? section as WorkspaceModule : "dashboard";
}
