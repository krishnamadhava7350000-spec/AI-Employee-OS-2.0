import { z } from "zod";
import { canManageBilling } from "@/lib/auth/roles";
import { getOrganizationContext } from "@/lib/auth/session";
import { getInvoiceDraft, getInvoiceItem } from "@/lib/data/invoice-preparation";
import { formatRupees } from "@/lib/data/pricing-draft";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await getOrganizationContext();
  const headers = { "Cache-Control": "private, no-store" };
  if (!context || !canManageBilling(context.role) || !z.uuid().safeParse(id).success) {
    return new Response(null, { status: 404, headers });
  }
  const { draft, error } = await getInvoiceDraft(context.supabase, context.activeOrganization.id, id);
  if (error) return new Response(null, { status: 503, headers });
  if (!draft) return new Response(null, { status: 404, headers });

  const content = [
    "Invoice draft",
    "Draft for review · Before tax",
    "",
    `Draft ID: ${draft.id}`,
    `Recipient: ${draft.recipient}`,
    `Reconciliation reference: ${draft.source_reference}`,
    `Service period (India Standard Time): ${draft.period_start} to ${draft.period_end}`,
    `Approved rate revision: ${draft.pricing_revision}`,
    "",
    ...draft.lines.map((line) => {
      const item = getInvoiceItem(line.item);
      return `${item.label}: ${line.quantity} ${item.quantityUnit} at ${formatRupees(BigInt(line.rate_paise))} ${item.rateUnit} · ${formatRupees(BigInt(line.amount_paise))}`;
    }),
    "",
    `Subtotal before tax: ${formatRupees(BigInt(draft.subtotal_paise))}`,
    "",
  ].join("\n");

  return new Response(content, {
    headers: {
      ...headers,
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="invoice-draft-${draft.id}.txt"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
