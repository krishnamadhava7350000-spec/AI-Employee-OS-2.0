import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { ConversationFilters } from "@/lib/conversation-filters";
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
  hasWhatsAppActivity: boolean;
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
  whatsapp_activity?: { id: string }[];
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
    hasWhatsAppActivity: Boolean(row.whatsapp_activity?.length),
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

const conversationPageSize = 24;

export async function listConversationPage(
  supabase: SupabaseClient,
  organizationId: string,
  filters: ConversationFilters,
) {
  const query = supabase.from("conversations")
    .select(`id, employee_id, channel, status, started_at, last_message_at, ai_employees(name),
      knowledge_gaps:messages!messages_conversation_fk${filters.knowledgeGap ? "!inner" : ""}(id),
      whatsapp_activity:messages!messages_conversation_fk${filters.channel === "whatsapp" ? "!inner" : ""}(id)`)
    .eq("organization_id", organizationId)
    .eq("knowledge_gaps.role", "assistant")
    .contains("knowledge_gaps.metadata", { knowledgeGap: true })
    .limit(1, { referencedTable: "knowledge_gaps" })
    .contains("whatsapp_activity.metadata", { channel: "whatsapp" })
    .limit(1, { referencedTable: "whatsapp_activity" });
  if (filters.channel && filters.channel !== "whatsapp") query.eq("channel", filters.channel);
  if (filters.status) query.eq("status", filters.status);

  const offset = (filters.page - 1) * conversationPageSize;
  const { data, error } = await query
    .order("last_message_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + conversationPageSize);
  if (error) throw dbError("Failed to load conversations", error);

  const rows = (data ?? []) as unknown as ConversationRow[];
  return {
    conversations: rows.slice(0, conversationPageSize).map(mapConversation),
    hasNextPage: filters.page < 9999 && rows.length > conversationPageSize,
  };
}

export async function listConversationMessages(
  supabase: SupabaseClient,
  organizationId: string,
  conversationId: string,
  page: number,
) {
  const pageSize = 100;
  const offset = (page - 1) * pageSize;
  const { data, error } = await supabase
    .from("messages")
    .select("id, role, content, citations, metadata, created_at")
    .eq("organization_id", organizationId)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .range(offset, offset + pageSize);

  if (error) throw dbError("Failed to load conversation messages", error);

  const rows = (data ?? []) as unknown as MessageRow[];
  const messages: ConversationMessage[] = rows.slice(0, pageSize).map((row) => ({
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
  return { messages, hasNextPage: page < 9999 && rows.length > pageSize };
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

export type ConversationAction = {
  id: string;
  tool_name: string;
  status: string;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
};

export async function listConversationActions(
  supabase: SupabaseClient,
  organizationId: string,
  conversationId: string,
): Promise<ConversationAction[]> {
  const { data, error } = await supabase
    .from("brain_actions")
    .select("id, tool_name, status, confirmed_at, created_at, updated_at")
    .eq("organization_id", organizationId)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(20);
  if (error) throw dbError("Failed to load conversation actions", error);
  return data ?? [];
}
