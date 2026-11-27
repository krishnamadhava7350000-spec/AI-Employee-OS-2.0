import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { PRICING_ITEMS } from "./pricing-draft";

const wholeNumber = z.string().regex(/^\d+$/);
const revision = z.number().int().positive();
const draftSummary = z.object({
  id: z.uuid(),
  recipient: z.string(),
  period_start: z.iso.date(),
  period_end: z.iso.date(),
  subtotal_paise: wholeNumber,
});
const preparation = z.object({
  approved: z.object({
    revision,
    rates: z.record(z.enum(PRICING_ITEMS.map((item) => item.id)), wholeNumber.nullable()),
  }).nullable(),
  drafts: z.array(draftSummary),
});
const draftDetail = draftSummary.extend({
  source_reference: z.string(),
  pricing_revision: revision,
  lines: z.array(z.object({
    item: z.enum(PRICING_ITEMS.map((item) => item.id)),
    quantity: wholeNumber,
    rate_paise: wholeNumber,
    amount_paise: wholeNumber,
  })),
}).nullable();

export function getInvoiceItem(id: NonNullable<z.infer<typeof draftDetail>>["lines"][number]["item"]) {
  return PRICING_ITEMS.find((item) => item.id === id)!;
}

export async function getInvoicePreparation(client: SupabaseClient, organizationId: string) {
  const result = await client.rpc("workspace_invoice_preparation", { p_org: organizationId })
    .abortSignal(AbortSignal.timeout(8000));
  if (result.error) return { data: null, error: result.error.code === "PGRST202" ? "migration" : "load" };
  const parsed = preparation.safeParse(result.data);
  return { data: parsed.success ? parsed.data : null, error: parsed.success ? null : "load" };
}

export async function getInvoiceDraft(client: SupabaseClient, organizationId: string, id: string) {
  const result = await client.rpc("workspace_invoice_draft", { p_org: organizationId, p_id: id })
    .abortSignal(AbortSignal.timeout(8000));
  if (result.error) return { draft: null, error: true };
  const parsed = draftDetail.safeParse(result.data);
  return { draft: parsed.success ? parsed.data : null, error: !parsed.success };
}
