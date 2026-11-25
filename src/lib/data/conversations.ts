import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/errors";

export type ConversationSummary = {
  id: string;
  employeeId: string;
  employeeName: string;
  channel: "web" | "internal" | "phone";
  status: "open" | "handoff" | "closed";
  startedAt: string;
  lastMessageAt: string;
  hasKnowledgeGap: boolean;
};

export type ConversationMessage = {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  citations: { documentId?: string; title?: string }[];
  metadata: Record<string, unknown>;
  createdAt: string;
};

type ConversationRow = {
  id: string;
  employee_id: string;
  channel: string;
  status: string;
  started_at: string;
  last_message_at: string;
  ai_employees: { name: string } | { name: string }[] | null;
  knowledge_gaps?: { id: string }[];
};

type MessageRow = {
  id: string;
  role: string;
  content: string;
  citations: unknown;
  metadata: unknown;
  created_at: string;
};

function dbError(message: string, error: unknown): AppError {
  return new AppError("internal", message, { cause: error });
}

function mapConversation(row: ConversationRow): ConversationSummary {
  const employee = Array.isArray(row.ai_employees)
    ? row.ai_employees[0]
    : row.ai_employees;

  return {
    id: row.id,
    employeeId: row.employee_id,
    employeeName: employee?.name ?? "Unknown employee",
    channel: row.channel as "web" | "internal" | "phone",
    status: row.status as "open" | "handoff" | "closed",
    startedAt: row.started_at,
    lastMessageAt: row.last_message_at,
    hasKnowledgeGap: Boolean(row.knowledge_gaps?.length),
  };
}

export async function listConversations(
  supabase: SupabaseClient,
  organizationId: string,
  limit = 50,
): Promise<ConversationSummary[]> {
  const { data, error } = await supabase
    .from("conversations")
    .select(
      "id, employee_id, channel, status, started_at, last_message_at, ai_employees(name), knowledge_gaps:messages!messages_conversation_fk(id)",
    )
    .eq("organization_id", organizationId)
    .eq("knowledge_gaps.role", "assistant")
    .contains("knowledge_gaps.metadata", { knowledgeGap: true })
    .limit(1, { referencedTable: "knowledge_gaps" })
    .order("last_message_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100));

  if (error) throw dbError("Failed to load conversations", error);
  return ((data ?? []) as unknown as ConversationRow[]).map(mapConversation);
}

export async function getConversation(
  supabase: SupabaseClient,
  organizationId: string,
  conversationId: string,
): Promise<ConversationSummary | null> {
  const { data, error } = await supabase
    .from("conversations")
    .select(
      "id, employee_id, channel, status, started_at, last_message_at, ai_employees(name)",
    )
    .eq("organization_id", organizationId)
    .eq("id", conversationId)
    .maybeSingle();

  if (error) throw dbError("Failed to load conversation", error);
  return data ? mapConversation(data as unknown as ConversationRow) : null;
}

export async function listConversationMessages(
  supabase: SupabaseClient,
  organizationId: string,
  conversationId: string,
  limit = 100,
): Promise<ConversationMessage[]> {
  const { data, error } = await supabase
    .from("messages")
    .select("id, role, content, citations, metadata, created_at")
    .eq("organization_id", organizationId)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(Math.min(Math.max(limit, 1), 200));

  if (error) throw dbError("Failed to load conversation messages", error);

  return ((data ?? []) as unknown as MessageRow[]).map((row) => ({
    id: row.id,
    role: row.role as ConversationMessage["role"],
    content: row.content,
    citations: Array.isArray(row.citations)
      ? (row.citations as ConversationMessage["citations"])
      : [],
    metadata:
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : {},
    createdAt: row.created_at,
  }));
}

export async function countConversations(
  supabase: SupabaseClient,
  organizationId: string,
): Promise<number> {
  const { count, error } = await supabase
    .from("conversations")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId);

  if (error) throw dbError("Failed to count conversations", error);
  return count ?? 0;
}
