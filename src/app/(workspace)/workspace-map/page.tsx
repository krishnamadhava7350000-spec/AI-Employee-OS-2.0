import type { Metadata } from "next";
import { cookies } from "next/headers";
import { WorkspaceMap } from "@/components/workspace/workspace-map";
import { PageHeader } from "@/components/workspace/page-header";
import { canManageBilling, canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Workspace map" };

export default async function WorkspaceMapPage() {
  const [{ role }, cookieStore] = await Promise.all([requireOrganizationContext(), cookies()]);
  return (
    <>
      <PageHeader title="Workspace map" description="Open a station to go directly to that part of your workspace." />
      <WorkspaceMap
        theme={cookieStore.get("aios-workspace-theme")?.value === "light" ? "light" : "dark"}
        canManage={canManageOrganization(role)}
        canBill={canManageBilling(role)}
      />
    </>
  );
}
