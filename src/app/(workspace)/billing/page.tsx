import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/workspace/page-header";
import { canManageBilling } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { formatNanoUsd, getBillingReview } from "@/lib/data/billing-review";
import { USAGE_KIND_LABELS } from "@/lib/data/provider-usage";

export const metadata: Metadata = { title: "Billing review" };
export const dynamic = "force-dynamic";

const monthFormat = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const counts = new Intl.NumberFormat("en-IN");
const months = [{ period: "current", label: "This month" }, { period: "previous", label: "Last month" }] as const;

export default async function BillingReviewPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const context = await requireOrganizationContext();
  if (!canManageBilling(context.role)) {
    return <><PageHeader title="Billing review" /><p className="panel p-5 text-muted">Only workspace owners can view billing review.</p></>;
  }

  const period = (await searchParams).month === "previous" ? "previous" : "current";
  const { data, migrationMissing } = await getBillingReview(context.supabase, context.activeOrganization.id, period);
  const totals = data?.activity.reduce((sum, row) => ({
    recorded: sum.recorded + row.recorded, settled: sum.settled + row.settled, priced: sum.priced + row.priced,
    external: sum.external + row.external_estimates, charged: sum.charged + BigInt(row.charged_nano_usd ?? "0"),
  }), { recorded: 0, settled: 0, priced: 0, external: 0, charged: 0n });

  return (
    <>
      <PageHeader title="Billing review" description="Review settled Experiential Labs credit charges matched to this workspace’s recorded usage."
        actions={<div className="flex flex-wrap gap-2">
          <Link href="/analytics" className="btn btn-sm btn-ghost">Back to Analytics</Link>
          <Link href="/billing/pricing" className="btn btn-sm btn-ghost">Customer pricing draft</Link>
          <Link href="/billing/invoices" className="btn btn-sm btn-ghost">Invoice preparation</Link>
        </div>} />
      <nav className="mb-4 flex flex-wrap gap-1" aria-label="Billing month">
        {months.map((month) => <Link key={month.period} href={`/billing?month=${month.period}`} prefetch={false}
          aria-current={period === month.period ? "page" : undefined}
          className={`btn btn-sm ${period === month.period ? "btn-primary" : "btn-ghost"}`}>{month.label}</Link>)}
      </nav>
      {data && totals ? (
        <div className="grid gap-4">
          <p className="text-sm text-muted"><time dateTime={data.month_start}>{monthFormat.format(new Date(`${data.month_start}T00:00:00Z`))}</time> · UTC</p>
          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="panel min-w-0 p-4"><dt className="text-sm text-muted">Confirmed credit charges</dt>
              <dd className="mt-2 break-words text-2xl font-semibold tabular-nums">{totals.priced ? formatNanoUsd(totals.charged) : "—"}</dd></div>
            <div className="panel p-4"><dt className="text-sm text-muted">Recorded responses with settled costs</dt>
              <dd className="mt-2 text-2xl font-semibold tabular-nums">{counts.format(totals.priced)} of {counts.format(totals.recorded)}</dd></div>
            <div className="panel p-4"><dt className="text-sm text-muted">Awaiting a cost match or price</dt>
              <dd className="mt-2 text-2xl font-semibold tabular-nums">{counts.format(totals.recorded - totals.priced)}</dd></div>
          </dl>
          <section className="panel min-w-0 p-4 sm:p-5" aria-labelledby="billing-activity">
            <h2 id="billing-activity" className="mb-3 font-medium">Charges by activity</h2>
            {data.activity.length ? <div className="overflow-x-auto">
              <table className="min-w-[33rem] w-full text-left text-sm">
                <thead className="text-xs text-muted"><tr>
                  <th scope="col" className="p-2 pl-0">Activity</th><th scope="col" className="p-2 text-right">Recorded</th>
                  <th scope="col" className="p-2 text-right">Matched</th><th scope="col" className="p-2 text-right">Price confirmed</th>
                  <th scope="col" className="p-2 pr-0 text-right">Charged credits</th>
                </tr></thead>
                <tbody className="divide-y divide-line border-t border-line">
                  {data.activity.map((row) => <tr key={row.kind} className="tabular-nums">
                    <th scope="row" className="py-3 pr-2 font-medium">{USAGE_KIND_LABELS[row.kind]}</th>
                    <td className="p-2 text-right">{counts.format(row.recorded)}</td><td className="p-2 text-right">{counts.format(row.settled)}</td>
                    <td className="p-2 text-right">{counts.format(row.priced)}</td>
                    <td className="p-2 pr-0 text-right">{row.charged_nano_usd === null ? "—" : formatNanoUsd(BigInt(row.charged_nano_usd))}</td>
                  </tr>)}
                </tbody>
              </table>
            </div> : <p className="py-3 text-sm text-muted">No provider usage was recorded for this month.</p>}
            {totals.external > 0 && <p className="mt-3 text-xs text-muted">{counts.format(totals.external)} matched responses include an estimate for an external provider. Those estimates are excluded.</p>}
            <p className="mt-3 text-xs text-muted">Uses the month the app recorded each response. Invoices and payments are pending.</p>
          </section>
        </div>
      ) : <p role="alert" className="notice notice-error">{migrationMissing ? "Apply the provider cost review migration to enable this report." : "Billing review could not be loaded. Reload to try again."}</p>}
    </>
  );
}
