import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/workspace/page-header";
import { canManageBilling } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { getInvoicePreparation } from "@/lib/data/invoice-preparation";
import { formatRupees, getPricingDraft, PRICING_ITEMS } from "@/lib/data/pricing-draft";
import { approveInvoicePricesAction, prepareInvoiceDraftAction } from "./actions";

export const metadata: Metadata = { title: "Invoice preparation" };
export const dynamic = "force-dynamic";

const errors: Record<string, string> = {
  invalid: "Enter a recipient, a reconciliation reference, an elapsed service period in India Standard Time, and at least one positive whole quantity.",
  stale: "The rates changed. Review the latest rates and submit again.",
  workspace: "The active workspace changed. Review the form before submitting again.",
  review: "Confirm your review before submitting.",
  rate: "Set and approve a rate for every activity included in this draft.",
  save: "The request could not be completed. Check the saved drafts before trying again.",
};

function showRate(rate: string | null) {
  return rate === null ? "Unset" : formatRupees(BigInt(rate));
}

export default async function InvoicePreparationPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, role, activeOrganization } = await requireOrganizationContext();
  if (!canManageBilling(role)) {
    return <><PageHeader title="Invoice preparation" /><p className="panel p-5 text-muted">Only workspace owners can prepare or view invoice drafts.</p></>;
  }
  const organizationId = activeOrganization.id;
  const [query, preparation, pricing] = await Promise.all([
    searchParams, getInvoicePreparation(supabase, organizationId), getPricingDraft(supabase, organizationId),
  ]);
  const message = typeof query.error === "string" && Object.hasOwn(errors, query.error) ? errors[query.error] : undefined;
  const approved = preparation.data?.approved;
  const proposed = pricing.draft;
  const hasProposedRate = proposed && PRICING_ITEMS.some((item) => proposed[item.field] !== null);

  return (
    <>
      <PageHeader title="Invoice preparation" description="Approve INR rates for draft preparation, then record reviewed quantities for an elapsed service period."
        actions={<div className="flex flex-wrap gap-2">
          <Link href="/billing" className="btn btn-sm btn-ghost">Billing review</Link>
          <Link href="/billing/pricing" className="btn btn-sm btn-ghost">Customer pricing draft</Link>
        </div>} />
      {message && <p role="alert" className="notice notice-error mb-4">{message}</p>}
      {query.approved === "1" && <p role="status" className="notice notice-success mb-4">Rates approved for invoice drafts.</p>}
      {preparation.data ? (
        <div className="grid gap-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="panel h-fit min-w-0 p-5" aria-labelledby="invoice-rates">
              <h2 id="invoice-rates" className="font-medium">Review proposed rates</h2>
              {pricing.error ? <p role="alert" className="notice notice-error mt-3">Proposed rates could not be loaded.</p> : hasProposedRate ? (
                <>
                  <p className="mt-2 text-sm text-muted">Proposed revision {proposed.revision}</p>
                  <dl className="mt-3 grid gap-2 text-sm">
                    {PRICING_ITEMS.map((item) => (
                      <div key={item.id} className="flex flex-wrap justify-between gap-2">
                        <dt className="text-muted">{item.label} ({item.rateUnit})</dt>
                        <dd className="break-all tabular-nums">{showRate(proposed[item.field])}</dd>
                      </div>
                    ))}
                  </dl>
                  {approved?.revision === proposed.revision ? <p className="mt-4 text-sm">This revision is approved for invoice drafts.</p> : (
                    <form action={approveInvoicePricesAction} className="mt-4 grid gap-3 border-t border-line pt-4">
                      <input name="organizationId" type="hidden" value={organizationId} />
                      <input name="revision" type="hidden" value={proposed.revision} />
                      <label className="flex items-start gap-2 text-sm">
                        <input name="reviewed" type="checkbox" value="yes" className="mt-1" required />
                        I reviewed these rates for invoice drafts.
                      </label>
                      <SubmitButton className="btn btn-primary justify-self-start" pendingLabel="Approving…">Approve rates</SubmitButton>
                    </form>
                  )}
                </>
              ) : <p className="mt-2 text-sm text-muted">Save at least one proposed rate in Customer pricing draft to start.</p>}
            </section>

            <section className="panel min-w-0 p-5" aria-labelledby="prepare-invoice">
              <h2 id="prepare-invoice" className="font-medium">Prepare an invoice draft</h2>
              {approved ? (
                <>
                  <p className="mt-2 text-sm text-muted">Uses approved revision {approved.revision}. Drafts show a before-tax subtotal for review.</p>
                  <form action={prepareInvoiceDraftAction} className="mt-4 grid gap-3">
                    <input name="organizationId" type="hidden" value={organizationId} />
                    <input name="id" type="hidden" value={randomUUID()} />
                    <input name="revision" type="hidden" value={approved.revision} />
                    <label><span className="field-label">Recipient name</span>
                      <input className="input mt-1" name="recipient" minLength={2} maxLength={120} required /></label>
                    <label><span className="field-label">Reconciliation reference</span>
                      <input className="input mt-1" name="source" minLength={3} maxLength={120} required /></label>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="min-w-0"><span className="field-label">Service period start</span>
                        <input className="input mt-1 min-w-0" name="start" type="date" required /></label>
                      <label className="min-w-0"><span className="field-label">Service period end</span>
                        <input className="input mt-1 min-w-0" name="end" type="date" required /></label>
                    </div>
                    <fieldset className="grid min-w-0 gap-3">
                      <legend className="mb-2 font-medium">Reconciled quantities</legend>
                      {PRICING_ITEMS.map((item) => (
                        <label key={item.id}>
                          <span className="field-label">{item.quantityUnit[0]?.toUpperCase()}{item.quantityUnit.slice(1)}</span>
                          <span className="ml-2 text-xs text-muted">{showRate(approved.rates[item.id])} · {item.rateUnit}</span>
                          <input className="input mt-1" name={item.id} inputMode="numeric" pattern="[0-9]*" maxLength={19} />
                        </label>
                      ))}
                    </fieldset>
                    <label className="flex items-start gap-2 text-sm">
                      <input name="reviewed" type="checkbox" value="yes" className="mt-1" required />
                      I reconciled these quantities against the referenced record for the period shown.
                    </label>
                    <SubmitButton className="btn btn-primary justify-self-start" pendingLabel="Preparing…">Save invoice draft</SubmitButton>
                  </form>
                </>
              ) : <p className="mt-2 text-sm text-muted">Approve a rate revision to prepare a draft.</p>}
            </section>
          </div>

          <section className="panel min-w-0 p-5" aria-labelledby="recent-drafts">
            <h2 id="recent-drafts" className="font-medium">Recent invoice drafts</h2>
            {preparation.data.drafts.length ? (
              <ul className="mt-2 divide-y divide-line">
                {preparation.data.drafts.map((draft) => (
                  <li key={draft.id}>
                    <Link href={`/billing/invoices/${draft.id}`} className="flex flex-wrap justify-between gap-2 py-3 hover:underline">
                      <span className="min-w-0 break-words">{draft.recipient} <span className="text-sm text-muted">· {draft.period_start} to {draft.period_end}</span></span>
                      <span className="break-all tabular-nums">{formatRupees(BigInt(draft.subtotal_paise))}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-sm text-muted">No invoice drafts yet.</p>}
          </section>
        </div>
      ) : <p role="alert" className="notice notice-error">{preparation.error === "migration" ? "Apply the invoice preparation migration to enable drafts." : "Invoice preparation could not be loaded."}</p>}
    </>
  );
}
