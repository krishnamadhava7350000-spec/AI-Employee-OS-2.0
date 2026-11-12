import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/errors";

export type WorkspaceStats = {
  employees: number;
  activeEmployees: number;
  readyDocuments: number;
  conversations: number;
  handoffs: number;
  executedActions: number;
};

async function count(
  supabase: SupabaseClient,
  table: string,
  organizationId: string,
  filters: Record<string, string> = {},
): Promise<number> {
  let query = supabase
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId);

  for (const [column, value] of Object.entries(filters)) {
    query = query.eq(column, value);
  }

  const { count: total, error } = await query;
  if (error) {
    throw new AppError("internal", `Failed to count ${table}`, { cause: error });
  }
  return total ?? 0;
}

export async function getWorkspaceStats(
  supabase: SupabaseClient,
  organizationId: string,
): Promise<WorkspaceStats> {
  const [
    employees,
    activeEmployees,
    readyDocuments,
    conversations,
    handoffs,
    executedActions,
  ] = await Promise.all([
    count(supabase, "ai_employees", organizationId),
    count(supabase, "ai_employees", organizationId, { status: "active" }),
    count(supabase, "knowledge_documents", organizationId, { status: "ready" }),
    count(supabase, "conversations", organizationId),
    count(supabase, "handoffs", organizationId),
    count(supabase, "brain_actions", organizationId, { status: "executed" }),
  ]);

  return {
    employees,
    activeEmployees,
    readyDocuments,
    conversations,
    handoffs,
    executedActions,
  };
}
