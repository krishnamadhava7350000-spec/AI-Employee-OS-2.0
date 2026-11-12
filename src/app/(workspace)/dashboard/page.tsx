import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/workspace/page-header";
import { canManageOrganization, roleLabel } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { listConversations } from "@/lib/data/conversations";
import { getOrganizationMemberCount } from "@/lib/data/orgs";
import { getWorkspaceStats } from "@/lib/data/stats";
import { formatDate } from "@/lib/format";
import { getProviderStatus } from "@/lib/providers";
import { isServiceRoleConfigured } from "@/lib/supabase/service";

export const metadata: Metadata = { title: "Overview" };

export const dynamic = "force-dynamic";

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

  const statsCards = [
    {
      label: "AI employees",
      value: `${stats.activeEmployees}/${stats.employees}`,
      hint: "Active / total",
    },
    {
      label: "Ready knowledge",
      value: String(stats.readyDocuments),
      hint: "Indexed documents",
    },
    {
      label: "Conversations",
      value: String(stats.conversations),
      hint: "Across all channels",
    },
    {
      label: "Verified actions",
      value: String(stats.executedActions),
      hint: `${stats.handoffs} handoff${stats.handoffs === 1 ? "" : "s"} recorded`,
    },
  ];

  const checklist = [
    {
      title: "Create an AI employee",
      body: "Persona, goals, tools, knowledge access and lifecycle.",
      href: "/employees",
      done: stats.employees > 0,
      action: "Manage employees",
    },
    {
      title: "Add approved knowledge",
      body: "Paste text or upload TXT, Markdown, CSV, JSON or PDF.",
      href: "/knowledge",
      done: stats.readyDocuments > 0,
      action: "Add knowledge",
    },
    {
      title: "Test the Brain",
      body: "Run the exact production path without public exposure.",
      href: "/employees",
      done: stats.conversations > 0,
      action: "Open an employee",
    },
    {
      title: "Share a public employee",
      body: "Only active employees answer. Add allowed origins before embedding.",
      href: "/employees",
      done: stats.activeEmployees > 0,
      action: "Activate an employee",
    },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Workspace"
        title={context.activeOrganization.name}
        description="Employees, approved knowledge and governed conversations — all scoped to this organization by Postgres row-level security."
        actions={
          <div className="flex items-center gap-2">
            <span className="badge">{roleLabel(context.role)}</span>
            {canManage && (
              <Link href="/employees/new" className="btn btn-primary btn-sm">
                New employee
              </Link>
            )}
          </div>
        }
      />

      {provider.mode === "disabled" && (
        <div className="notice notice-error mb-4" role="alert">
          No AI provider is configured. Employee chat is disabled. Add{" "}
          <code className="font-mono text-[11px]">EXPLABS_API_KEY</code> to
          enable the Experiential Labs gateway.
        </div>
      )}

      {provider.mode === "demo" && (
        <div className="notice mb-4">
          <span className="badge badge-warn shrink-0">Demo</span>
          <span>
            No provider key is set, so deterministic local responses and hash
            embeddings are active for development. Add an Experiential Labs key
            for real grounded answers.
          </span>
        </div>
      )}

      {!serviceRole && (
        <div className="notice mb-4">
          <span className="badge badge-warn shrink-0">Server key</span>
          <span>
            <code className="font-mono text-[11px]">
              SUPABASE_SERVICE_ROLE_KEY
            </code>{" "}
            is not set. Brain execution and public chat stay disabled until the
            server-only key is added. It is never sent to the browser.
          </span>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {statsCards.map((stat) => (
          <div key={stat.label} className="panel p-5">
            <p className="eyebrow text-[8.5px]">{stat.label}</p>
            <p className="mt-2 text-[25px] font-medium tracking-[-0.03em]">
              {stat.value}
            </p>
            <p className="mt-1 text-[11px] text-faint">{stat.hint}</p>
          </div>
        ))}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[1.15fr_0.85fr]">
        <section className="panel">
          <div className="panel-head">
            <h2 className="text-[13.5px] font-medium">Launch checklist</h2>
            <span className="badge">
              {checklist.filter((item) => item.done).length}/{checklist.length}
            </span>
          </div>
          <ul>
            {checklist.map((item) => (
              <li
                key={item.title}
                className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 last:border-b-0"
              >
                <div className="flex min-w-0 gap-3">
                  <span
                    className={
                      item.done
                        ? "mt-1 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-accent text-[9px] font-bold text-accent-ink"
                        : "mt-1 h-4 w-4 shrink-0 rounded-full border border-line-strong"
                    }
                    aria-hidden="true"
                  >
                    {item.done ? "✓" : ""}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-medium">{item.title}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-faint">
                      {item.body}
                    </p>
                  </div>
                </div>
                <Link
                  href={item.href}
                  className="btn btn-ghost btn-sm shrink-0"
                >
                  {item.action}
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="text-[13.5px] font-medium">Recent conversations</h2>
            <Link
              href="/conversations"
              className="text-[11px] text-muted hover:text-ink"
            >
              View all
            </Link>
          </div>

          {conversations.length === 0 ? (
            <div className="p-5">
              <p className="text-[12.5px] text-muted">
                No conversations yet. Open an employee and use the internal
                playground to exercise the same Brain path customers use.
              </p>
              <Link
                href="/employees"
                className="btn btn-ghost btn-sm mt-4"
              >
                Open employees
              </Link>
            </div>
          ) : (
            <ul>
              {conversations.map((conversation) => (
                <li
                  key={conversation.id}
                  className="border-b border-line last:border-b-0"
                >
                  <Link
                    href={`/conversations/${conversation.id}`}
                    className="flex items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-raised-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px]">
                        {conversation.employeeName}
                      </p>
                      <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-[0.08em] text-faint">
                        {conversation.channel} · {conversation.status}
                      </p>
                    </div>
                    <span className="shrink-0 text-[10.5px] text-faint">
                      {formatDate(conversation.lastMessageAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <section className="panel p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[13.5px] font-medium">Model routing</h2>
            <span
              className={
                provider.mode === "experiential"
                  ? "badge badge-accent"
                  : "badge badge-warn"
              }
            >
              {provider.mode}
            </span>
          </div>
          <dl className="mt-4 space-y-3">
            {[
              ["Provider", provider.label],
              ["Chat model", provider.model],
              ["Embedding model", provider.embeddingModel],
              ["Vector size", String(provider.dimensions)],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-4">
                <dt className="text-[11.5px] text-faint">{label}</dt>
                <dd className="truncate font-mono text-[10.5px] text-muted">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 border-t border-line pt-4 text-[11px] leading-relaxed text-faint">
            {provider.detail}
          </p>
        </section>

        <section className="panel p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[13.5px] font-medium">Governed by default</h2>
            <span className="badge badge-accent">Phases 2–6</span>
          </div>
          <ul className="mt-4 space-y-3">
            {[
              "Employees, lifecycle and tool allowlists are tenant-scoped by RLS.",
              "Knowledge retrieval is organization-scoped, with employee-level scopes.",
              "Sensitive actions use single-use confirmation, leases and fencing.",
              "Timeouts stay uncertain; successful actions are reconciled before claiming success.",
              "Injection attempts are blocked before any model call.",
            ].map((item) => (
              <li
                key={item}
                className="flex gap-2.5 text-[11.5px] leading-[1.6] text-muted"
              >
                <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" />
                {item}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <p className="mt-4 px-1 text-[10.5px] leading-relaxed text-faint">
        {memberCount} member{memberCount === 1 ? "" : "s"} in this workspace.
        Voice, phone and WhatsApp channels remain future phases and are not
        enabled by this build.
      </p>
    </>
  );
}
