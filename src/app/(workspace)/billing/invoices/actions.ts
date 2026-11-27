"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { canManageBilling } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { parseExampleQuantity } from "@/lib/data/pricing-draft";

const revisionSchema = z.string().regex(/^\d{1,10}$/).transform(Number)
  .pipe(z.number().int().positive().max(2_147_483_647));
const draftSchema = z.object({
  id: z.uuid(),
  recipient: z.string().trim().min(2).max(120),
  source: z.string().trim().min(3).max(120),
  start: z.iso.date(),
  end: z.iso.date(),
});

async function requireInvoiceReview(formData: FormData) {
  const context = await requireOrganizationContext();
  if (!canManageBilling(context.role)) redirect("/billing/invoices");
  if (formData.get("organizationId") !== context.activeOrganization.id) redirect("/billing/invoices?error=workspace");
  if (formData.get("reviewed") !== "yes") redirect("/billing/invoices?error=review");
  const revision = revisionSchema.safeParse(formData.get("revision"));
  if (!revision.success) redirect("/billing/invoices?error=stale");
  return { ...context, revision: revision.data };
}

export async function approveInvoicePricesAction(formData: FormData) {
  const { supabase, activeOrganization, revision } = await requireInvoiceReview(formData);
  const { data, error } = await supabase.rpc("approve_workspace_invoice_prices", {
    p_org: activeOrganization.id,
    p_revision: revision,
    p_reviewed: true,
  }).abortSignal(AbortSignal.timeout(8000));
  if (error) redirect("/billing/invoices?error=save");
  if (data !== true) redirect("/billing/invoices?error=stale");
  revalidatePath("/billing/invoices");
  redirect("/billing/invoices?approved=1");
}

export async function prepareInvoiceDraftAction(formData: FormData) {
  const { supabase, activeOrganization, revision } = await requireInvoiceReview(formData);
  const details = draftSchema.safeParse({
    id: formData.get("id"),
    recipient: formData.get("recipient"),
    source: formData.get("source"),
    start: formData.get("start"),
    end: formData.get("end"),
  });
  const chatInput = parseExampleQuantity(formData.get("chat_input"));
  const chatOutput = parseExampleQuantity(formData.get("chat_output"));
  const embedding = parseExampleQuantity(formData.get("embedding"));
  const callSeconds = parseExampleQuantity(formData.get("call"));
  if (!details.success || chatInput === undefined || chatOutput === undefined ||
    embedding === undefined || callSeconds === undefined) {
    redirect("/billing/invoices?error=invalid");
  }
  const { id, recipient, source, start, end } = details.data;
  const { data, error } = await supabase.rpc("prepare_workspace_invoice_draft", {
    p_org: activeOrganization.id,
    p_id: id,
    p_revision: revision,
    p_recipient: recipient,
    p_source: source,
    p_start: start,
    p_end: end,
    p_chat_input: chatInput.toString(),
    p_chat_output: chatOutput.toString(),
    p_embedding: embedding.toString(),
    p_call_seconds: callSeconds.toString(),
    p_reviewed: true,
  }).abortSignal(AbortSignal.timeout(8000));
  if (error?.code === "23514") redirect("/billing/invoices?error=rate");
  if (error?.code === "22023") redirect("/billing/invoices?error=invalid");
  if (error) redirect("/billing/invoices?error=save");
  if (data !== id) redirect("/billing/invoices?error=stale");
  revalidatePath("/billing/invoices");
  redirect(`/billing/invoices/${id}`);
}
