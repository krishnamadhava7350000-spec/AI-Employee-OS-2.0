import type { Metadata } from "next";
import Link from "next/link";
import { BillingNav } from "@/components/workspace/billing-nav";
import { PageHeader } from "@/components/workspace/page-header";
import { SubmitButton } from "@/components/submit-button";
import { canManageBilling } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { exampleCharge, formatRupees, getPricingDraft, parseExampleQuantity, PRICING_ITEMS, rupeeInput } from "@/lib/data/pricing-draft";
import { savePricingDraftAction } from "./actions";

export const metadata: Metadata = { title: "Customer pricing draft" };
export const dynamic = "force-dynamic";

const errors: Record<string, string> = {
  invalid: "Enter nonnegative rupee amounts with up to two decimal places, or leave rates blank.",
  conflict: "The draft changed while you were editing. Review the latest rates before saving.",
  workspace: "The active workspace changed. Review its rates before saving.",
  save: "The pricing draft could not be saved. Try again.",
};

export default async function PricingDraftPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const context = await requireOrganizationContext();
  if (!canManageBilling(context.role)) {
    return <><PageHeader title="Customer pricing draft" /><p className="panel p-5 text-muted">Only workspace owners can view or edit customer pricing.</p></>;
  }
  const query = await searchParams;
  const { draft, error } = await getPricingDraft(context.supabase, context.activeOrganization.id);
  const example = query.example === "1";
  const items = PRICING_ITEMS.map((item) => {
    const value = query[`quantity_${item.id}`];
    const quantity = parseExampleQuantity(value);
    return { ...item, value: typeof value === "string" ? value.slice(0, 19) : "", quantity,
      charge: quantity === undefined ? null : exampleCharge(draft?.[item.field], quantity, item.divisor) };
  });
  const invalidExample = items.some((item) => item.quantity === undefined);
  const missingRate = items.some((item) => item.charge === null);
  const subtotal = items.reduce((sum, item) => sum + (item.charge ?? 0n), 0n);
  const message = typeof query.error === "string" && Object.hasOwn(errors, query.error) ? errors[query.error] : undefined;

  return (
    <>
      <PageHeader title="Customer pricing draft" description="Save proposed INR rates for usage plans and estimate charges with example quantities. Drafts are inactive until approved in invoices."
        actions={<Link href="/billing" className="btn btn-sm btn-ghost">Back to Billing review</Link>} />
      <BillingNav />
      {message && <p role="alert" className="notice notice-error mb-4">{message}</p>}
      {query.saved === "1" && <p role="status" className="notice notice-success mb-4">Pricing draft saved.</p>}
      {error ? <p role="alert" className="notice notice-error">{error === "migration" ? "Apply the customer pricing migration to enable drafts." : "The pricing draft could not be loaded."}</p> : (
        <div className="grid gap-4 lg:grid-cols-2">
          <form action={savePricingDraftAction} className="panel grid h-fit min-w-0 gap-4 p-5">
            <h2 className="font-medium">Proposed rates</h2>
            <p className="text-sm text-muted">A blank rate is unset. Enter 0.00 for an explicitly free activity.</p>
            <input name="revision" type="hidden" value={draft?.revision ?? 0} />
            <input name="organizationId" type="hidden" value={context.activeOrganization.id} />
            {PRICING_ITEMS.map((item) => (
              <label key={item.id}>
                <span className="field-label">{item.label} rate in INR ({item.rateUnit})</span>
                <input className="input mt-1" name={item.id} type="text" inputMode="decimal" maxLength={20}
                  defaultValue={rupeeInput(draft?.[item.field])} />
              </label>
            ))}
            <SubmitButton className="btn btn-primary justify-self-start" pendingLabel="Saving…">Save pricing draft</SubmitButton>
          </form>

          <section className="panel min-w-0 p-5" aria-labelledby="estimate-heading">
            <h2 id="estimate-heading" className="font-medium">Example calculation</h2>
            <p className="mt-2 text-sm text-muted">Uses your saved rates and the quantities entered here. Call seconds are prorated by the minute. Each line rounds to the nearest paise.</p>
            <form action="/billing/pricing" method="get" className="mt-4 grid gap-3">
              <input type="hidden" name="example" value="1" />
              {items.map((item) => (
                <label key={item.id}>
                  <span className="field-label">Example {item.quantityUnit}</span>
                  <input className="input mt-1" name={`quantity_${item.id}`} type="text" inputMode="numeric" maxLength={19} defaultValue={item.value} />
                </label>
              ))}
              <button type="submit" className="btn btn-ghost justify-self-start">Calculate example</button>
            </form>
            {example && (invalidExample ? <p role="alert" className="notice notice-error mt-4">Enter whole, nonnegative example quantities.</p> : (
              <div className="mt-4 border-t border-line pt-4">
                <dl className="grid gap-2 text-sm">
                  {items.filter((item) => item.quantity !== 0n).map((item) => (
                    <div key={item.id} className="flex flex-wrap justify-between gap-2">
                      <dt className="text-muted">{item.label}</dt><dd className="break-all tabular-nums">{item.charge === null ? "Rate needed" : formatRupees(item.charge)}</dd>
                    </div>
                  ))}
                </dl>
                <p role="status" className="mt-3 break-words font-medium">{missingRate ? "Save a rate for each activity used to calculate the subtotal." : `Example subtotal ${formatRupees(subtotal)} before tax`}</p>
              </div>
            ))}
          </section>
        </div>
      )}
    </>
  );
}
