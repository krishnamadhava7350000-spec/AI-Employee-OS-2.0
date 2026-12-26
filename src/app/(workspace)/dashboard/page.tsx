import type { Metadata } from "next";
import Link from "next/link";
import { canManageBilling, canManageOrganization, roleLabel } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { CONVERSATION_CHANNELS, CONVERSATION_STATUSES, formatConversationTime } from "@/lib/conversation-filters";
import { listConversations } from "@/lib/data/conversations";
import { getOrganizationMemberCount } from "@/lib/data/orgs";
import { getWorkspaceStats } from "@/lib/data/stats";
import { getProviderStatus } from "@/lib/providers";
import { isServiceRoleConfigured } from "@/lib/supabase/service";
import { WorkspaceObject, ModuleIcon } from "@/components/workspace/module-object";
import "./overview.css";

export const metadata: Metadata = { title: "Overview" };
export const dynamic = "force-dynamic";

const counts = new Intl.NumberFormat("en-IN");

export default async function DashboardPage() {
  const context = await requireOrganizationContext();
  const organizationId = context.activeOrganization.id;
  const [memberCount, stats, conversations] = await Promise.all([
    getOrganizationMemberCount(context.supabase, organizationId),
    getWorkspaceStats(context.supabase, organizationId),
    listConversations(context.supabase, organizationId, 6),
  ]);
  const provider = getProviderStatus();
  const serviceRole = isServiceRoleConfigured();
  const canManage = canManageOrganization(context.role);
  const canBill = canManageBilling(context.role);

  const metrics = [
    { label: "Active employees", value: stats.activeEmployees, detail: `of ${counts.format(stats.employees)} employees`, href: "/employees" },
    { label: "Ready documents", value: stats.readyDocuments, detail: "Approved knowledge", href: "/knowledge" },
    { label: "Conversations", value: stats.conversations, detail: "Across all channels", href: "/conversations" },
    { label: "Verified actions", value: stats.executedActions, detail: `${counts.format(stats.handoffs)} recorded handoffs`, href: "/follow-ups" },
  ];
  const checklist = [
    { title: "Create an employee", href: "/employees", done: stats.employees > 0 },
    { title: "Index approved knowledge", href: "/knowledge", done: stats.readyDocuments > 0 },
    { title: "Start a conversation", href: "/conversations", done: stats.conversations > 0 },
    { title: "Activate an employee", href: "/employees", done: stats.activeEmployees > 0 },
  ];
  const completed = checklist.filter((item) => item.done).length;

  return (
    <div className="overview">
      <header className="overview-hero">
        <div className="overview-hero-content">
          <p className="overview-kicker">Workspace overview</p>
          <h1>{context.activeOrganization.name}</h1>
          <p className="overview-members">{roleLabel(context.role)} · <Link href="/team">{memberCount} member{memberCount === 1 ? "" : "s"}</Link></p>
          <div className="overview-actions">
            {canManage && <Link href="/employees/new" className="overview-primary">New employee <span aria-hidden="true">↗</span></Link>}
            <Link href="/conversations" className="overview-secondary">Open conversations</Link>
            {canBill && <Link href="/billing/plans" className="overview-secondary">Plans &amp; billing</Link>}
          </div>
        </div>
        <WorkspaceObject shortcuts />
      </header>

      {provider.mode === "disabled" && <p className="notice notice-error" role="alert">{provider.detail}</p>}
      {!serviceRole && <p className="notice" role="alert">Add the server-only Supabase key to enable Brain execution and public chat.</p>}

      <ul className="overview-metrics" aria-label="Workspace activity">
        {metrics.map(({ label, value, detail, href }) => (
          <li key={label}>
            <Link href={href}>
              <ModuleIcon href={href} />
              <span className="overview-metric-label">{label}</span>
              <div className="overview-metric-value"><strong>{counts.format(value)}</strong><span>{detail}</span></div>
              <span className="overview-metric-arrow" aria-hidden="true">↗</span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="overview-grid">
        <section className="overview-panel" aria-labelledby="overview-conversations">
          <div className="overview-panel-head">
            <h2 id="overview-conversations">Recent conversations</h2>
            <Link href="/conversations">View all <span aria-hidden="true">↗</span></Link>
          </div>
          {conversations.length === 0 ? (
            <div className="overview-empty">
              <p>No conversations yet. Open an employee’s Playground to start your first test conversation.</p>
              <Link href="/employees" className="btn btn-ghost btn-sm">Open employees</Link>
            </div>
          ) : (
            <ul className="overview-activity">
              {conversations.map((conversation) => {
                const channel = CONVERSATION_CHANNELS.find(({ value }) => value === conversation.channel);
                const status = CONVERSATION_STATUSES.find(({ value }) => value === conversation.status);
                return (
                  <li key={conversation.id}>
                    <Link href={`/conversations/${conversation.id}`}>
                      <span className="overview-activity-mark" aria-hidden="true">{conversation.employeeName.slice(0, 1)}</span>
                      <div className="min-w-0">
                        <p className="truncate font-medium">{conversation.employeeName}</p>
                        <p className="mt-0.5 text-xs text-muted">{channel?.label ?? conversation.channel} · {status?.label ?? conversation.status}</p>
                      </div>
                      <time dateTime={conversation.lastMessageAt}>{formatConversationTime(conversation.lastMessageAt)} IST</time>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section className="overview-panel" aria-labelledby="overview-checklist">
          <div className="overview-panel-head">
            <h2 id="overview-checklist">Launch checklist</h2><span>{completed}/{checklist.length} done</span>
          </div>
          <progress className="overview-progress" value={completed} max={checklist.length} aria-label="Launch checklist progress" />
          <ul className="overview-checklist">
            {checklist.map(({ title, href, done }) => (
              <li key={title}>
                <Link href={href}>
                  <span className={done ? "overview-check-done" : ""} aria-hidden="true">{done ? "✓" : ""}</span>
                  {title}
                  <small>{done ? "Done" : "Open"}</small>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="overview-panel p-4 sm:p-5" aria-labelledby="overview-quick-tools">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="overview-quick-tools" className="text-[15px] font-semibold">Workspace tools &amp; shortcuts</h2>
          <Link href="/workspace-map" className="text-xs text-muted hover:underline">Open 3D workspace map ↗</Link>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/team" className="btn btn-sm btn-ghost">Team &amp; invites</Link>
          {canManage && <Link href="/employees/simulator" className="btn btn-sm btn-ghost">Workflow simulator</Link>}
          {canManage && <Link href="/knowledge/facts" className="btn btn-sm btn-ghost">Review facts</Link>}
          {canManage && <Link href="/leads/intake" className="btn btn-sm btn-ghost">Lead intake</Link>}
          {canManage && <Link href="/analytics" className="btn btn-sm btn-ghost">Insights &amp; analytics</Link>}
          {canBill && <Link href="/billing/plans" className="btn btn-sm btn-ghost">Plans &amp; tiers</Link>}
          {canBill && <Link href="/calls/studio?tab=plan" className="btn btn-sm btn-ghost">Sandbox credits</Link>}
        </div>
      </section>

      <details className="overview-panel overview-provider">
        <summary>Model routing <span className={provider.mode === "experiential" ? "badge badge-accent" : "badge badge-warn"}>{provider.label}</span></summary>
        <dl>
          <div><dt>Chat model</dt><dd>{provider.model ?? "Unavailable"}</dd></div>
          <div><dt>Embedding model</dt><dd>{provider.embeddingModel ?? "Unavailable"}</dd></div>
          <div><dt>Vector size</dt><dd>{provider.dimensions}</dd></div>
        </dl>
        <p>{provider.detail}</p>
      </details>
    </div>
  );
}
