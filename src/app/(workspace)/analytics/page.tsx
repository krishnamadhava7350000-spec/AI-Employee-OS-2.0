import { OutcomeTotals } from "@/components/workspace/outcomes";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/workspace/page-header";
import { canManageBilling, canManageOrganization, roleLabel } from "@/lib/auth/roles";
import { listOrganizationMembers } from "@/lib/data/orgs";
import { USAGE_KIND_LABELS } from "@/lib/data/provider-usage";
import { requireOrganizationContext } from "@/lib/auth/session";
import {
  ANALYTICS_PERIODS, getWorkspaceAnalytics, getWorkspaceProviderUsage, parseAnalyticsPeriod,
  type AnalyticsReport, type ProviderUsageReport,
} from "@/lib/data/analytics";

export const metadata: Metadata = { title: "Analytics" };
export const dynamic = "force-dynamic";

const dateLabel = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const number = new Intl.NumberFormat("en-IN");

function formatDay(day: string) {
  return dateLabel.format(new Date(`${day}T00:00:00Z`));
}

function formatDuration(seconds: number | null) {
  if (seconds === null) return "—";
  if (seconds < 60) return `${seconds}s`;
  return `${number.format(Math.floor(seconds / 60))}m ${seconds % 60}s`;
}

function ConversationTrend({ days }: { days: AnalyticsReport["days"] }) {
  const peak = Math.max(0, ...days.map((date) => date.web + date.phone));
  const first = days.at(0);
  const last = days.at(-1);
  return (
    <section className="panel min-w-0 p-4 sm:p-5" aria-labelledby="analytics-trend">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 id="analytics-trend" className="font-medium">Customer conversations by day</h2>
        <div className="flex items-center gap-4 text-xs text-muted">
          <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2 w-2 rounded-sm bg-accent" />Web</span>
          <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2 w-2 rounded-sm bg-sky-400" />Phone</span>
        </div>
      </div>
      {peak > 0 && first && last ? (
        <>
          <div className="overflow-x-auto" aria-hidden="true">
            <div style={{ minWidth: Math.max(260, days.length * 6) }}>
              <div className="flex h-36 items-stretch gap-0.5 border-y border-line sm:h-44">
                {days.map(({ day, web, phone }) => (
                  <div key={day} title={`${formatDay(day)} · ${web} web · ${phone} phone`} className="flex min-w-[3px] flex-1 flex-col justify-end">
                    <span className="bg-sky-400" style={{ height: `${phone / peak * 100}%` }} />
                    <span className="bg-accent" style={{ height: `${web / peak * 100}%` }} />
                  </div>
                ))}
              </div>
              <div className="mt-2 flex justify-between gap-2 text-xs text-muted">
                <span>{formatDay(first.day)}</span><span>{formatDay(last.day)}</span>
              </div>
            </div>
          </div>
          <details className="mt-4 text-sm">
            <summary className="w-fit cursor-pointer text-muted">Show daily counts</summary>
            <table className="mt-3 w-full text-left text-sm">
              <thead className="text-muted"><tr><th scope="col" className="py-2">Date</th><th scope="col" className="py-2">Web</th><th scope="col" className="py-2">Phone</th></tr></thead>
              <tbody className="divide-y divide-line">
                {days.map((date) => <tr key={date.day} className="border-t border-line">
                  <th scope="row" className="py-2 font-normal"><time dateTime={date.day}>{formatDay(date.day)}</time></th>
                  <td>{number.format(date.web)}</td><td>{number.format(date.phone)}</td>
                </tr>)}
              </tbody>
            </table>
          </details>
        </>
      ) : <p className="py-5 text-sm text-muted">No new customer conversations in this period.</p>}
    </section>
  );
}

function TokenCount({ tokens, count, responses }: { tokens: number | null; count: number; responses: number }) {
  return (
    <>
      {tokens === null ? "—" : number.format(tokens)}
      {count < responses && <span className="block whitespace-nowrap text-xs text-muted">{number.format(count)} of {number.format(responses)} reported</span>}
    </>
  );
}

function ProviderUsage({ rows, migrationMissing }: { rows: ProviderUsageReport | null; migrationMissing: boolean }) {
  return (
    <section className="panel min-w-0 p-4 sm:p-5" aria-labelledby="provider-usage">
      <h2 id="provider-usage" className="mb-3 font-medium">Provider-reported token usage</h2>
      {rows === null ? (
        <p role="alert" className="notice notice-error">
          {migrationMissing ? "Apply the provider usage migration to enable this report." : "Provider usage could not be loaded."}
        </p>
      ) : rows.length ? (
        <div className="overflow-x-auto">
          <table className="min-w-[42rem] w-full text-left text-sm">
            <thead className="text-xs text-muted">
              <tr><th scope="col" className="p-2 pl-0">Employee and activity</th><th scope="col" className="p-2">Model</th>
                <th scope="col" className="p-2 text-right">Responses</th><th scope="col" className="p-2 text-right">Input tokens</th>
                <th scope="col" className="p-2 pr-0 text-right">Output tokens</th></tr>
            </thead>
            <tbody className="divide-y divide-line border-t border-line">
              {rows.map((row) => (
                <tr key={JSON.stringify([row.employee_id, row.kind, row.provider, row.model])} className="tabular-nums">
                  <th scope="row" className="max-w-44 break-words py-3 pr-2 font-medium">
                    {row.employee_name ?? "Workspace"}<span className="block text-xs font-normal text-muted">{USAGE_KIND_LABELS[row.kind]}</span>
                  </th>
                  <td className="max-w-48 break-all p-2"><span className="font-mono text-xs">{row.model}</span>
                    <span className="block text-xs text-muted">{row.provider}</span></td>
                  <td className="p-2 text-right">{number.format(row.responses)}</td>
                  <td className="p-2 text-right"><TokenCount tokens={row.input_tokens} count={row.input_reported} responses={row.responses} /></td>
                  <td className="p-2 pr-0 text-right">{row.kind === "chat" ? (
                    <TokenCount tokens={row.output_tokens} count={row.output_reported} responses={row.responses} />
                  ) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="py-3 text-sm text-muted">No provider responses recorded in this period.</p>}
      <p className="mt-3 text-xs text-muted">Includes recorded chat replies and embedding batches since metering began. Missing token counts remain unknown.</p>
    </section>
  );
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const context = await requireOrganizationContext();
  if (!canManageOrganization(context.role)) {
    return <><PageHeader title="Analytics" /><p className="panel p-5 text-muted">Only workspace owners and admins can view analytics.</p></>;
  }

  const period = parseAnalyticsPeriod((await searchParams).days);
  const [{ report, migrationMissing }, usage, members] = await Promise.all([
    getWorkspaceAnalytics(context.supabase, context.activeOrganization.id, period),
    getWorkspaceProviderUsage(context.supabase, context.activeOrganization.id, period),
    listOrganizationMembers(context.supabase, context.activeOrganization.id),
  ]);
  const totals = report?.employees.reduce((sum, row) => ({
    customers: sum.customers + row.web + row.phone,
    actions: sum.actions + row.verified_actions,
    completed: sum.completed + row.completed_calls,
    timed: sum.timed + row.timed_calls,
    seconds: sum.seconds + (row.call_seconds ?? 0),
  }), { customers: 0, actions: 0, completed: 0, timed: 0, seconds: 0 });

  return (
    <>
      <PageHeader title="Analytics" description="Track customer activity, tool results, and recorded call time by employee."
        actions={<div className="flex flex-wrap gap-2"><nav className="flex flex-wrap gap-1" aria-label="Reporting period">
          {ANALYTICS_PERIODS.map((days) => (
            <Link key={days} href={`/analytics?days=${days}`} prefetch={false}
              aria-current={period === days ? "page" : undefined}
              className={`btn btn-sm ${period === days ? "btn-primary" : "btn-ghost"}`}>
              {days} days
            </Link>
          ))}
        </nav>{canManageBilling(context.role) && <Link href="/billing" className="btn btn-sm btn-ghost">Billing &amp; plans</Link>}<Link href="/team" className="btn btn-sm btn-ghost">Team &amp; users ({members.length})</Link></div>} />
      {report && totals ? (
        <div className="grid gap-5">
          <OutcomeTotals context={context} days={period} />
          <p className="text-sm text-muted">
            <time dateTime={report.start_date}>{formatDay(report.start_date)}</time>–<time dateTime={report.end_date}>{formatDay(report.end_date)}</time> · India Standard Time
          </p>
          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="panel p-4">
              <dt className="text-sm text-muted">New customer conversations</dt>
              <dd className="mt-2 text-3xl font-semibold tabular-nums">{number.format(totals.customers)}</dd>
            </div>
            <div className="panel p-4">
              <dt className="text-sm text-muted">Bookings and handoffs marked verified by tools</dt>
              <dd className="mt-2 text-3xl font-semibold tabular-nums">{number.format(totals.actions)}</dd>
            </div>
            <div className="panel p-4">
              <dt className="text-sm text-muted">Reported call duration</dt>
              <dd className="mt-2 text-3xl font-semibold tabular-nums">{formatDuration(totals.timed > 0 ? totals.seconds : null)}</dd>
              <dd className="mt-1 text-xs text-muted">Duration available for {number.format(totals.timed)} of {number.format(totals.completed)} completed imports</dd>
            </div>
          </dl>
          <ConversationTrend days={report.days} />
          <section className="panel min-w-0 p-4 sm:p-5" aria-labelledby="analytics-breakdown">
            <h2 id="analytics-breakdown" className="mb-3 font-medium">Activity by employee</h2>
            {report.employees.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-[36rem] w-full text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr><th scope="col" className="p-2 pl-0">Employee</th><th scope="col" className="p-2 text-right">Web</th>
                      <th scope="col" className="p-2 text-right">Phone</th><th scope="col" className="p-2 text-right">Playground</th>
                      <th scope="col" className="p-2 text-right">Bookings and handoffs</th><th scope="col" className="p-2 pr-0 text-right">Call duration</th></tr>
                  </thead>
                  <tbody className="divide-y divide-line border-t border-line">
                    {report.employees.map((row) => (
                      <tr key={row.id} className="tabular-nums">
                        <th scope="row" className="max-w-44 break-words py-3 pr-2 font-medium"><Link href={`/employees/${row.id}`} className="hover:underline">{row.name}</Link></th>
                        <td className="p-2 text-right">{number.format(row.web)}</td><td className="p-2 text-right">{number.format(row.phone)}</td>
                        <td className="p-2 text-right">{number.format(row.playground)}</td><td className="p-2 text-right">{number.format(row.verified_actions)}</td>
                        <td className="p-2 pr-0 text-right">{formatDuration(row.call_seconds)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="py-3 text-sm text-muted">No employee activity in this period.</p>}
            <p className="mt-3 text-xs text-muted">Call duration uses completed carrier imports with reported durations. Playground activity is listed separately from customer activity.</p>
          </section>
        </div>
      ) : (
        <p role="alert" className="notice notice-error">
          {migrationMissing ? "Apply the workspace analytics migration to enable this report." : "Analytics could not be loaded. Reload to try again."}
        </p>
      )}
      <div className="mt-5"><ProviderUsage {...usage} /></div>

      <section className="panel mt-5 min-w-0 p-4 sm:p-5" aria-labelledby="analytics-users">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="analytics-users" className="font-medium">Workspace users &amp; access</h2>
            <p className="text-xs text-muted">
              {number.format(members.length)} active {members.length === 1 ? "member" : "members"} in {context.activeOrganization.name}. Conversation metrics are grouped by employee above.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/team" className="btn btn-sm btn-ghost">Manage users &amp; invites</Link>
            {canManageBilling(context.role) && (
              <Link href="/billing/plans" className="btn btn-sm btn-ghost">Plans &amp; billing</Link>
            )}
          </div>
        </div>
        <ul className="divide-y divide-line border-t border-line text-sm">
          {members.slice(0, 6).map((member) => (
            <li key={member.user_id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span className="min-w-0 break-all font-medium">{member.email}</span>
              <span className="badge">{roleLabel(member.role)}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
