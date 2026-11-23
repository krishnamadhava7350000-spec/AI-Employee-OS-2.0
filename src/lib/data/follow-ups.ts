import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/errors";

export const FOLLOW_UP_STATUSES = ["requested", "acknowledged", "closed"] as const;
export type FollowUpStatus = typeof FOLLOW_UP_STATUSES[number];
export const FOLLOW_UP_LABELS: Record<FollowUpStatus, string> = {
  requested: "New",
  acknowledged: "In progress",
  closed: "Resolved",
};

type FollowUpRow = {
  id: string;
  conversation_id: string;
  reason: string;
  contact: string | null;
  status: FollowUpStatus;
  assigned_to: string | null;
  created_at: string;
  updated_at: string;
  conversations: { channel: string } | null;
};

export async function listFollowUps(
  supabase: SupabaseClient,
  organizationId: string,
  filters: { reference?: string; status?: FollowUpStatus; page: number },
) {
  const pageSize = 25;
  const offset = (filters.page - 1) * pageSize;
  let query = supabase.from("handoffs")
    .select("id, conversation_id, reason, contact, status, assigned_to, created_at, updated_at, conversations!handoffs_conversation_fk(channel)")
    .eq("organization_id", organizationId);
  if (filters.status) query = query.eq("status", filters.status);
  if (filters.reference) {
    query = query
      .gte("id", `${filters.reference}-0000-0000-0000-000000000000`)
      .lte("id", `${filters.reference}-ffff-ffff-ffff-ffffffffffff`);
  }
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + pageSize);

  if (error) throw new AppError("internal", "Failed to load follow-ups", { cause: error });
  const rows = (data ?? []) as unknown as FollowUpRow[];
  return { requests: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
}

export async function updateFollowUp(
  supabase: SupabaseClient,
  organizationId: string,
  input: { id: string; updatedAt: string; assignedTo: string | null; status: FollowUpStatus },
) {
  const { data, error } = await supabase.from("handoffs")
    .update({ assigned_to: input.assignedTo, status: input.status })
    .eq("organization_id", organizationId)
    .eq("id", input.id)
    .eq("updated_at", input.updatedAt)
    .select("id")
    .maybeSingle();

  if (error?.code === "23503") {
    throw new AppError("validation", "Invalid assignee", {
      publicMessage: "Choose a current member of this workspace.",
    });
  }
  if (error) throw new AppError("internal", "Failed to update follow-up", { cause: error });
  if (!data) {
    throw new AppError("conflict", "Follow-up changed or unavailable", {
      publicMessage: "This request changed or is unavailable. Reload the inbox and try again.",
    });
  }
}
