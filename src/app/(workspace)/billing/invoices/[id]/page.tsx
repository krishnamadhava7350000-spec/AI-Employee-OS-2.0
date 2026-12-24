import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { BillingNav } from "@/components/workspace/billing-nav";
import { PageHeader } from "@/components/workspace/page-header";
import { canManageBilling } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { getInvoiceDraft, getInvoiceItem } from "@/lib/data/invoice-preparation";
import { formatRupees } from "@/lib/data/pricing-draft";

export const metadata: Metadata = { title: "Invoice draft" };
export const dynamic = "force-dynamic";

const counts = new Intl.NumberFormat("en-IN");

export default async function InvoiceDraftPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, role, activeOrganization } = await requireOrganizationContext();
  const { id } = await params;
  if (!canManageBilling(role) || !z.uuid().safeParse(id).success) notFound();
  const { draft, error } = await getInvoiceDraft(supabase, activeOrganization.id, id);
  if (error) return <><PageHeader title="Invoice draft" /><p role="alert" className="notice notice-error">The invoice draft could not be loaded.</p></>;
  if (!draft) notFound();

  return (
    <>
      <PageHeader title="Invoice draft" description="Draft for review · Before tax"
        actions={<div className="flex flex-wrap gap-2">
          <Link href="/billing/invoices" className="btn btn-sm btn-ghost">Invoice preparation</Link>
          <a href={`/billing/invoices/${draft.id}/download`} className="btn btn-sm btn-primary">Download draft</a>
        </div>} />
      <BillingNav />
      <section className="panel min-w-0 p-5" aria-labelledby="invoice-details">
        <h2 id="invoice-details" className="font-medium">Draft details</h2>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted">Recipient</dt><dd className="break-words">{draft.recipient}</dd></div>
          <div><dt className="text-muted">Reconciliation reference</dt><dd className="break-words">{draft.source_reference}</dd></div>
          <div><dt className="text-muted">Service period (India Standard Time)</dt><dd>{draft.period_start} to {draft.period_end}</dd></div>
          <div><dt className="text-muted">Approved rate revision</dt><dd>{draft.pricing_revision}</dd></div>
        </dl>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[30rem] text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr><th scope="col" className="p-2">Activity</th><th scope="col" className="p-2">Quantity</th>
                <th scope="col" className="p-2">Approved rate</th><th scope="col" className="p-2 text-right">Amount</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {draft.lines.map((line) => {
                const item = getInvoiceItem(line.item);
                return <tr key={line.item}>
                  <th scope="row" className="p-2 font-medium">{item.label}</th>
                  <td className="p-2">{counts.format(BigInt(line.quantity))} {item.quantityUnit}</td>
                  <td className="p-2">{formatRupees(BigInt(line.rate_paise))} {item.rateUnit}</td>
                  <td className="p-2 text-right tabular-nums">{formatRupees(BigInt(line.amount_paise))}</td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-4 break-words border-t border-line pt-4 text-right font-semibold">
          Subtotal before tax {formatRupees(BigInt(draft.subtotal_paise))}
        </p>
      </section>
    </>
  );
}
