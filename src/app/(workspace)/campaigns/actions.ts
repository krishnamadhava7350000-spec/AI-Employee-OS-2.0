"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { CAMPAIGN_LIMIT, listCampaignLeads } from "@/lib/data/campaigns";

const campaignDraft = z.object({
  id: z.uuid(), employee: z.uuid(),
  name: z.string().trim().min(2).max(80), opening: z.string().trim().min(10).max(400),
  leads: z.array(z.uuid()).min(1).max(CAMPAIGN_LIMIT),
});
const campaignStep = z.object({ id: z.uuid(), step: z.enum(["approve", "rehearse", "cancel"]) });

async function manager() {
  const context = await requireOrganizationContext();
  if (!canManageOrganization(context.role)) redirect("/campaigns?error=permission");
  return context;
}

export async function createCampaignAction(formData: FormData) {
  const { supabase, activeOrganization } = await manager();
  const parsed = campaignDraft.safeParse({
    id: formData.get("id"), employee: formData.get("employee"), name: formData.get("name"),
    opening: formData.get("opening"), leads: formData.getAll("leads"),
  });
  if (!parsed.success || new Set(parsed.data.leads).size !== parsed.data.leads.length) {
    redirect("/campaigns?error=invalid");
  }
  const { data, error } = await supabase.rpc("create_call_campaign", {
    p_org: activeOrganization.id, p_campaign: parsed.data.id, p_employee: parsed.data.employee,
    p_name: parsed.data.name, p_opening: parsed.data.opening, p_leads: parsed.data.leads,
  });
  if (error) redirect("/campaigns?error=unavailable");
  if (data !== true) redirect("/campaigns?error=ineligible");
  revalidatePath("/campaigns");
  redirect(`/campaigns/${parsed.data.id}?saved=draft`);
}

export async function transitionCampaignAction(formData: FormData) {
  const { supabase, activeOrganization } = await manager();
  const parsed = campaignStep.safeParse({ id: formData.get("id"), step: formData.get("step") });
  if (!parsed.success) redirect("/campaigns?error=invalid");
  const { id, step } = parsed.data;
  const path = `/campaigns/${id}`;
  if (step === "approve" && formData.get("reviewed") !== "yes") redirect(`${path}?error=review`);
  const { data, error } = await supabase.rpc("transition_call_campaign", {
    p_org: activeOrganization.id, p_campaign: id, p_step: step,
  });
  if (error) redirect(`${path}?error=unavailable`);
  if (data !== true) redirect(`${path}?error=ineligible`);
  revalidatePath("/campaigns");
  revalidatePath(path);
  redirect(`${path}?saved=${step}`);
}

export async function recipientPage(workspace: string, page: number, search: string) {
  const { supabase, activeOrganization } = await manager();
  if (workspace !== activeOrganization.id || !Number.isSafeInteger(page) || page < 1 ||
      page > 1000000 || typeof search !== "string" || search.length > 80) return null;
  const { data, count, error } = await listCampaignLeads(supabase, workspace, { eligible: true, search, page });
  if (error) return null;
  return { rows: data.map(({ id, name, phone }) => ({ id, name, phone })), total: count ?? 0 };
}
