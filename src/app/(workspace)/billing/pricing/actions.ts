"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { canManageBilling } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { parseRupees } from "@/lib/data/pricing-draft";

export async function savePricingDraftAction(formData: FormData) {
  const context = await requireOrganizationContext();
  if (!canManageBilling(context.role)) redirect("/billing/pricing?error=forbidden");
  if (formData.get("organizationId") !== context.activeOrganization.id) redirect("/billing/pricing?error=workspace");

  const revision = formData.get("revision");
  const chatInput = parseRupees(formData.get("chat_input"));
  const chatOutput = parseRupees(formData.get("chat_output"));
  const embedding = parseRupees(formData.get("embedding"));
  const callMinute = parseRupees(formData.get("call"));
  if (typeof revision !== "string" || !/^\d{1,10}$/.test(revision) || Number(revision) > 2_147_483_647 ||
    [chatInput, chatOutput, embedding, callMinute].some((rate) => rate === undefined)) {
    redirect("/billing/pricing?error=invalid");
  }

  const { data, error } = await context.supabase.rpc("save_workspace_pricing_draft", {
    p_org: context.activeOrganization.id, p_revision: Number(revision),
    p_chat_input_paise: chatInput, p_chat_output_paise: chatOutput,
    p_embedding_paise: embedding, p_call_minute_paise: callMinute,
  }).abortSignal(AbortSignal.timeout(8000));
  if (error) redirect("/billing/pricing?error=save");
  if (data !== true) redirect("/billing/pricing?error=conflict");
  revalidatePath("/billing/pricing");
  redirect("/billing/pricing?saved=1");
}
