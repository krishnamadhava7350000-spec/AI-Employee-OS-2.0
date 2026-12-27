import type { Metadata } from "next";
import Link from "next/link";
import { BillingNav } from "@/components/workspace/billing-nav";
import { PageHeader } from "@/components/workspace/page-header";
import { canManageBilling } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { formatNanoUsd, getBillingReview } from "@/lib/data/billing-review";
import { formatRupees, getPricingDraft, PRICING_ITEMS } from "@/lib/data/pricing-draft";
import { USAGE_KIND_LABELS } from "@/lib/data/provider-usage";
import { CHANNEL_PLAN_TEST_CREDITS } from "@/lib/plans";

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
  const [{ data, migrationMissing }, pricing] = await Promise.all([
    getBillingReview(context.supabase, context.activeOrganization.id, period),
    getPricingDraft(context.supabase, context.activeOrganization.id),
  ]);
  const totals = data?.activity.reduce((sum, row) => ({
    recorded: sum.recorded + row.recorded, settled: sum.settled + row.settled, priced: sum.priced + row.priced,
    external: sum.external + row.external_estimates, charged: sum.charged + BigInt(row.charged_nano_usd ?? "0"),
  }), { recorded: 0, settled: 0, priced: 0, external: 0, charged: 0n });

  return (
    <>
      <PageHeader title="Billing review" description="Review monthly settled Experiential Labs charges, configure customer pricing drafts, or open sandbox channel plans."
        actions={<Link href="/analytics" className="btn btn-sm btn-ghost">Back to Analytics</Link>} />
      <BillingNav />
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
          <section className="panel min-w-0 p-4 sm:p-5" aria-labelledby="what-things-cost">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="what-things-cost" className="font-medium">What things cost</h2>
              <Link href="/billing/pricing" className="btn btn-sm btn-ghost">Customer pricing</Link>
            </div>
            <p className="mt-2 text-sm text-muted">INR customer rates saved for this workspace. A blank rate is not set.</p>
            {pricing.error === "migration" ? (
              <p className="mt-3 text-sm text-muted">Apply the customer pricing migration to show saved rates.</p>
            ) : (
              <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                {PRICING_ITEMS.map((item) => {
                  const rate = pricing.draft?.[item.field] ?? null;
                  return (
                    <div key={item.id} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2">
                      <dt className="text-muted">{item.label}</dt>
                      <dd className="break-all tabular-nums">
                        {rate === null ? "Not set" : `${formatRupees(BigInt(rate))} ${item.rateUnit}`}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            )}
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <dt className="text-muted">Workspace &amp; Playground</dt>
                <dd>₹0 in sandbox, no card charge</dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <dt className="text-muted">Phone &amp; WhatsApp channel (sandbox)</dt>
                <dd>{CHANNEL_PLAN_TEST_CREDITS} test credits per channel per month, first channel includes the number</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-muted">INR rates exclude GST. Invoice drafts are before tax. Payments and tax invoices are not live yet.</p>
          </section>
        </div>
      ) : <p role="alert" className="notice notice-error">{migrationMissing ? "Apply the provider cost review migration to enable this report." : "Billing review could not be loaded. Reload to try again."}</p>}
    </>
  );
}
