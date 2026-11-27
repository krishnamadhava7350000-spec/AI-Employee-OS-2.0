"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { LEAD_STAGES } from "@/lib/data/campaigns";
import { indianMobile } from "@/lib/phone/outbound";

const newLead = z.object({ name: z.string().trim().min(2).max(80), phone: z.string().max(32) });
const leadChange = z.object({
  id: z.uuid(),
  updatedAt: z.iso.datetime({ offset: true }),
  stage: z.enum(LEAD_STAGES),
  permission: z.enum(["keep", "grant", "withdraw"]),
  reference: z.string().trim().max(200),
});

async function manager() {
  const context = await requireOrganizationContext();
  if (!canManageOrganization(context.role)) redirect("/leads?error=permission");
  return context;
}

export async function createLeadAction(formData: FormData) {
  const { supabase, activeOrganization } = await manager();
  const parsed = newLead.safeParse({ name: formData.get("name"), phone: formData.get("phone") });
  const number = parsed.success && indianMobile(parsed.data.phone);
  if (!parsed.success || !number) redirect("/leads?error=invalid");
  const { error } = await supabase.rpc("create_campaign_lead", {
    p_org: activeOrganization.id, p_name: parsed.data.name, p_phone: number,
  });
  if (error) redirect(error.code === "23505" ? "/leads?error=duplicate" : "/leads?error=unavailable");
  revalidatePath("/leads");
  redirect("/leads?saved=created");
}

export async function updateLeadAction(formData: FormData) {
  const { supabase, activeOrganization } = await manager();
  const parsed = leadChange.safeParse({
    id: formData.get("id"), updatedAt: formData.get("updatedAt"), stage: formData.get("stage"),
    permission: formData.get("permission"), reference: formData.get("reference"),
  });
  if (!parsed.success || (parsed.data.permission === "grant" &&
    (parsed.data.reference.length < 3 || formData.get("confirmedConsent") !== "yes"))) {
    redirect("/leads?error=consent");
  }
  const { data, error } = await supabase.rpc("update_campaign_lead", {
    p_org: activeOrganization.id, p_lead: parsed.data.id, p_updated_at: parsed.data.updatedAt,
    p_stage: parsed.data.stage, p_permission: parsed.data.permission, p_reference: parsed.data.reference || null,
  });
  if (error) redirect("/leads?error=unavailable");
  if (data !== true) redirect("/leads?error=stale");
  revalidatePath("/leads");
  revalidatePath("/campaigns");
  redirect("/leads?saved=updated");
}
