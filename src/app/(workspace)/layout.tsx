import { cookies } from "next/headers";
import { switchOrganizationAction } from "@/app/(workspace)/actions";
import { Logo } from "@/components/logo";
import { MobileNav, SidebarNav } from "@/components/workspace/nav";
import { ViewStage } from "@/components/workspace/view-stage";
import { ThemeSwitch } from "@/components/workspace/theme-switch";
import { requireOrganizationContext } from "@/lib/auth/session";
import { canManageBilling, canManageOrganization, roleLabel } from "@/lib/auth/roles";

import "./workspace.css";

export default async function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [context, cookieStore] = await Promise.all([requireOrganizationContext(), cookies()]);
  const { user, role, memberships, activeOrganization } = context;
  const canManage = canManageOrganization(role);
  const canBill = canManageBilling(role);
  const theme = cookieStore.get("aios-workspace-theme")?.value === "light" ? "light" : "dark";

  const organizationSwitcher = memberships.length > 1 && (
    <form action={switchOrganizationAction} className="mt-2 flex gap-1.5" key={activeOrganization.id}>
      <label className="min-w-0 flex-1">
        <span className="sr-only">Active organization</span>
        <select
          name="organizationId"
          defaultValue={activeOrganization.id}
          className="input w-full py-1.5 text-sm"
        >
          {memberships.map(({ organization }) => (
            <option key={organization.id} value={organization.id}>{organization.name}</option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn btn-ghost btn-sm px-2.5">Switch</button>
    </form>
  );

  return (
    <div className="workspace" data-theme={theme}>
      <aside className="sidebar">
        <div className="px-2 pb-6">
          <Logo />
        </div>

        <div className="organization-card rounded-xl border border-line bg-raised p-2.5">
          <p className="eyebrow px-1 text-[8.5px]">Organization</p>
          <p className="mt-1.5 truncate px-1 text-[13px] font-medium">
            {activeOrganization.name}
          </p>
          <div className="mt-2 flex items-center justify-between gap-2 px-1">
            <span className="badge">{roleLabel(role)}</span>
            <span className="truncate font-mono text-[9px] text-faint">
              /{activeOrganization.slug}
            </span>
          </div>

          {organizationSwitcher}
        </div>

        <div className="mt-6">
          <p className="eyebrow mb-2 px-2 text-[8.5px]">Workspace</p>
          <SidebarNav canManage={canManage} canBill={canBill} />
        </div>

        <div className="mt-auto border-t border-line pt-3">
          <div className="mb-2 px-2"><ThemeSwitch theme={theme} /></div>
          <p className="truncate px-2 pb-2 text-[11px] text-faint">
            {user.email}
          </p>
          <form method="post" action="/auth/sign-out">
            <button type="submit" className="nav-link w-full text-left">
              Sign out
            </button>
          </form>
        </div>
      </aside>

      <div className="workspace-main">
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b border-line px-4 py-2.5 lg:hidden">
          <Logo />
          <div className="flex items-center gap-2">
            <ThemeSwitch theme={theme} />
            <form method="post" action="/auth/sign-out">
              <button
                type="submit"
                className="rounded-lg px-2 py-1.5 text-[11px] text-muted hover:text-ink"
              >
                Exit
              </button>
            </form>
          </div>
          <div className="col-span-2 min-w-0">
            {organizationSwitcher && <div className="mb-2">{organizationSwitcher}</div>}
            <MobileNav canManage={canManage} canBill={canBill} />
          </div>
        </header>

        <main className="workspace-content">
          <ViewStage>{children}</ViewStage>
        </main>
      </div>
    </div>
  );
}
