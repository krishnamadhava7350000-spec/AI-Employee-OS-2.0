import "server-only";
import { PAGE_SIZE } from "./pages";

import type { SupabaseClient } from "@supabase/supabase-js";

export const LEAD_STAGES = ["new", "contacted", "qualified", "closed"] as const;
export const CAMPAIGN_LIMIT = 50;
export const CAMPAIGN_LABELS = {
  draft: "Draft", approved: "Approved for rehearsal", rehearsed: "Rehearsed", cancelled: "Cancelled",
};

export type Lead = {
  id: string;
  name: string;
  phone: string;
  stage: typeof LEAD_STAGES[number];
  consent_reference: string | null;
  consent_at: string | null;
  opted_out_at: string | null;
  updated_at: string;
};

type Campaign = {
  id: string;
  name: string;
  opening: string;
  status: keyof typeof CAMPAIGN_LABELS;
  created_at: string;
  approved_at: string | null;
  finished_at: string | null;
  ai_employees: { name: string } | null;
};

type Recipient = {
  lead_id: string;
  approved_consent_at: string | null;
  outcome: "pending" | "eligible" | "skipped";
  campaign_leads: Pick<Lead, "name" | "phone" | "stage" | "consent_at" | "opted_out_at"> | null;
};

const leadColumns = "id, name, phone, stage, consent_reference, consent_at, opted_out_at, updated_at";
const campaignColumns = "id, name, opening, status, created_at, approved_at, finished_at, ai_employees(name)";

export function campaignLeadEligible(lead: Pick<Lead, "stage" | "consent_at" | "opted_out_at">) {
  return Boolean(lead.consent_at && !lead.opted_out_at && lead.stage !== "closed");
}

export function listCampaignLeads(
  client: SupabaseClient,
  organization: string,
  options: { eligible?: boolean; search?: string; page?: number } = {},
) {
  const offset = ((options.page ?? 1) - 1) * PAGE_SIZE;
  const query = client.from("campaign_leads").select(leadColumns, { count: "exact" }).eq("organization_id", organization);
  if (options.eligible) query.not("consent_at", "is", null).is("opted_out_at", null).neq("stage", "closed");
  if (options.search) {
    const search = options.search.replace(/[\\%_*]/g, "\\$&");
    query.ilike("name", `%${search}%`);
  }
  return query.order("created_at", { ascending: false }).order("id").range(offset, offset + PAGE_SIZE - 1).overrideTypes<Lead[], { merge: false }>();
}

export function listCallCampaigns(client: SupabaseClient, organization: string) {
  return client.from("call_campaigns").select(campaignColumns).eq("organization_id", organization)
    .order("created_at", { ascending: false }).limit(100).overrideTypes<Campaign[], { merge: false }>();
}

export function findCallCampaign(client: SupabaseClient, organization: string, id: string) {
  return client.from("call_campaigns").select(campaignColumns).eq("organization_id", organization)
    .eq("id", id).maybeSingle().overrideTypes<Campaign, { merge: false }>();
}

export function listCallRecipients(client: SupabaseClient, organization: string, id: string) {
  return client.from("call_campaign_recipients")
    .select("lead_id, approved_consent_at, outcome, campaign_leads(name, phone, stage, consent_at, opted_out_at)")
    .eq("organization_id", organization).eq("campaign_id", id).order("lead_id")
    .overrideTypes<Recipient[], { merge: false }>();
}
