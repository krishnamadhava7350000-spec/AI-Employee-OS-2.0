import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revisionSchema, type ProfileRevision } from "@/lib/data/revisions";
import { AppError } from "@/lib/errors";
import type { EmployeeRecord } from "@/lib/data/employees";

export type ConversationRecord = {
  revision?: ProfileRevision;
  id: string;
  organizationId: string;
  employeeId: string;
  sessionId: string | null;
  channel: "web" | "internal" | "phone";
  status: "open" | "handoff" | "closed";
};

export type MessageRecord = {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  citations: { documentId?: string; title?: string }[];
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type ActionRecord = {
  id: string;
  organizationId: string;
  employeeId: string;
  conversationId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  status:
    | "proposed"
    | "confirmed"
    | "executing"
    | "executed"
    | "failed"
    | "uncertain"
    | "cancelled"
    | "expired";
  idempotencyKey: string;
  fencingToken: number;
  createdAt: string;
};

type ConversationRow = {
  version: unknown;
  id: string;
  organization_id: string;
  employee_id: string;
  session_id: string | null;
  channel: string;
  status: string;
};

type MessageRow = {
  id: string;
  role: string;
  content: string;
  citations: unknown;
  metadata: unknown;
  created_at: string;
};

type ActionRow = {
  id: string;
  organization_id: string;
  employee_id: string;
  conversation_id: string;
  tool_name: string;
  arguments: unknown;
  status: string;
  idempotency_key: string;
  fencing_token: number;
  created_at: string;
};

function dbError(message: string, error: unknown): AppError {
  return new AppError("internal", message, { cause: error });
}

function mapConversation(row: ConversationRow): ConversationRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    employeeId: row.employee_id,
    sessionId: row.session_id,
    revision: revisionSchema.parse(row.version),
    channel: row.channel as "web" | "internal" | "phone",
    status: row.status as ConversationRecord["status"],
  };
}

function mapAction(row: ActionRow): ActionRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    employeeId: row.employee_id,
    conversationId: row.conversation_id,
    toolName: row.tool_name,
    arguments:
      row.arguments && typeof row.arguments === "object"
        ? (row.arguments as Record<string, unknown>)
        : {},
    status: row.status as ActionRecord["status"],
    idempotencyKey: row.idempotency_key,
    fencingToken: row.fencing_token,
    createdAt: row.created_at,
  };
}

const conversationColumns =
  "id,organization_id,employee_id,session_id,channel,status,version:employee_revisions!conversation_revision_fk(revision,trial,profile)";

export async function createConversation(
  service: SupabaseClient,
  employee: EmployeeRecord,
  options: { channel: "web" | "internal"; sessionId?: string; revision?: number },
): Promise<ConversationRecord> {
  const { data, error } = await service
    .from("conversations")
    .insert({
      organization_id: employee.organizationId,
      employee_id: employee.id,
      session_id: options.sessionId ?? null,
      channel: options.channel,
      ...(options.revision && { profile_revision: options.revision }),
    })
    .select(
      conversationColumns,
    )
    .single();

  if (error) throw dbError("Failed to create conversation", error);
  return mapConversation(data as unknown as ConversationRow);
}

export async function getConversationById(
  service: SupabaseClient,
  conversationId: string,
  organizationId: string,
): Promise<ConversationRecord | null> {
  const { data, error } = await service
    .from("conversations")
    .select(conversationColumns)
    .eq("id", conversationId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (error) throw dbError("Failed to load conversation", error);
  return data ? mapConversation(data as unknown as ConversationRow) : null;
}

export async function getConversationBySession(
  service: SupabaseClient,
  input: {
    sessionId: string;
    employeeId: string;
    organizationId: string;
  },
): Promise<ConversationRecord | null> {
  const { data, error } = await service
    .from("conversations")
    .select(conversationColumns)
    .eq("session_id", input.sessionId)
    .eq("employee_id", input.employeeId)
    .eq("organization_id", input.organizationId)
    .maybeSingle();

  if (error) throw dbError("Failed to load session conversation", error);
  return data ? mapConversation(data as unknown as ConversationRow) : null;
}

export async function insertMessage(
  service: SupabaseClient,
  input: {
    organizationId: string;
    conversationId: string;
    role: MessageRecord["role"];
    content: string;
    citations?: MessageRecord["citations"];
    metadata?: Record<string, unknown>;
  },
): Promise<MessageRecord> {
  const { data, error } = await service
    .from("messages")
    .insert({
      organization_id: input.organizationId,
      conversation_id: input.conversationId,
      role: input.role,
      content: input.content.slice(0, 12000),
      citations: input.citations ?? [],
      metadata: input.metadata ?? {},
    })
    .select("id, role, content, citations, metadata, created_at")
    .single();

  if (error) throw dbError("Failed to persist message", error);

  const row = data as unknown as MessageRow;
  return {
    id: row.id,
    role: row.role as MessageRecord["role"],
    content: row.content,
    citations: Array.isArray(row.citations)
      ? (row.citations as MessageRecord["citations"])
      : [],
    metadata:
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : {},
    createdAt: row.created_at,
  };
}

export async function listRecentMessages(
  service: SupabaseClient,
  conversationId: string,
  limit = 18,
): Promise<MessageRecord[]> {
  const { data, error } = await service
    .from("messages")
    .select("id, role, content, citations, metadata, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 40));

  if (error) throw dbError("Failed to load messages", error);

  return ((data ?? []) as unknown as MessageRow[])
    .map((row) => ({
      id: row.id,
      role: row.role as MessageRecord["role"],
      content: row.content,
      citations: Array.isArray(row.citations)
        ? (row.citations as MessageRecord["citations"])
        : [],
      metadata:
        row.metadata && typeof row.metadata === "object"
          ? (row.metadata as Record<string, unknown>)
          : {},
      createdAt: row.created_at,
    }))
    .reverse();
}

export async function touchConversation(
  service: SupabaseClient,
  conversationId: string,
  organizationId: string,
  status?: ConversationRecord["status"],
): Promise<void> {
  const { error } = await service
    .from("conversations")
    .update({
      last_message_at: new Date().toISOString(),
      ...(status ? { status } : {}),
    })
    .eq("id", conversationId)
    .eq("organization_id", organizationId);

  if (error) throw dbError("Failed to update conversation", error);
}

export async function insertAction(
  service: SupabaseClient,
  input: {
    organizationId: string;
    employeeId: string;
    conversationId: string;
    toolName: string;
    args: Record<string, unknown>;
    idempotencyKey: string;
    status: "proposed" | "confirmed";
    confirmationTokenHash?: string;
    confirmationExpiresAt?: string;
  },
): Promise<ActionRecord> {
  const { data, error } = await service
    .from("brain_actions")
    .insert({
      organization_id: input.organizationId,
      employee_id: input.employeeId,
      conversation_id: input.conversationId,
      tool_name: input.toolName,
      arguments: input.args,
      status: input.status,
      idempotency_key: input.idempotencyKey,
      ...(input.confirmationTokenHash
        ? {
            confirmation_token_hash: input.confirmationTokenHash,
            confirmation_expires_at: input.confirmationExpiresAt,
          }
        : {}),
    })
    .select(
      "id, organization_id, employee_id, conversation_id, tool_name, arguments, status, idempotency_key, fencing_token, created_at",
    )
    .single();

  if (error) throw dbError("Failed to create action", error);
  return mapAction(data as unknown as ActionRow);
}

export async function getActionForConversation(
  service: SupabaseClient,
  input: {
    actionId: string;
    conversationId: string;
    employeeId: string;
    organizationId: string;
  },
): Promise<ActionRecord | null> {
  const { data, error } = await service
    .from("brain_actions")
    .select(
      "id, organization_id, employee_id, conversation_id, tool_name, arguments, status, idempotency_key, fencing_token, created_at",
    )
    .eq("id", input.actionId)
    .eq("conversation_id", input.conversationId)
    .eq("employee_id", input.employeeId)
    .eq("organization_id", input.organizationId)
    .maybeSingle();

  if (error) throw dbError("Failed to load action", error);
  return data ? mapAction(data as unknown as ActionRow) : null;
}

export async function claimAction(
  service: SupabaseClient,
  actionId: string,
  leaseOwner: string,
): Promise<ActionRecord | null> {
  const { data, error } = await service.rpc("claim_brain_action", {
    p_action_id: actionId,
    p_lease_owner: leaseOwner,
    p_lease_seconds: 30,
  });

  if (error) throw dbError("Failed to claim action", error);
  const row = Array.isArray(data) ? (data[0] as ActionRow | undefined) : undefined;
  return row ? mapAction(row) : null;
}

export async function confirmAndClaimAction(
  service: SupabaseClient,
  input: {
    actionId: string;
    tokenHash: string;
    leaseOwner: string;
  },
): Promise<ActionRecord | null> {
  const { data, error } = await service.rpc(
    "confirm_and_claim_brain_action",
    {
      p_action_id: input.actionId,
      p_token_hash: input.tokenHash,
      p_lease_owner: input.leaseOwner,
      p_lease_seconds: 30,
    },
  );

  if (error) throw dbError("Failed to confirm action", error);
  const row = Array.isArray(data) ? (data[0] as ActionRow | undefined) : undefined;
  return row ? mapAction(row) : null;
}

export type VerifiedActionReceipt = {
  summary: string;
  reference?: string;
  timelineRecorded?: boolean;
};

export async function getVerifiedActionReceipt(
  service: SupabaseClient, action: ActionRecord,
): Promise<VerifiedActionReceipt | null> {
  const { data, error } = await service.from("brain_actions").select("execution_result")
    .eq("id", action.id).eq("organization_id", action.organizationId)
    .eq("employee_id", action.employeeId).eq("conversation_id", action.conversationId)
    .eq("idempotency_key", action.idempotencyKey).eq("status", "executed").maybeSingle();
  if (error) throw dbError("Failed to read the verified receipt", error);
  const receipt = data?.execution_result;
  if (receipt?.verified !== true || typeof receipt.summary !== "string") return null;
  return {
    summary: receipt.summary,
    reference: typeof receipt.reference === "string" ? receipt.reference : undefined,
    timelineRecorded: receipt.timelineRecorded === true,
  };
}

export async function completeAction(
  service: SupabaseClient,
  input: {
    actionId: string;
    leaseOwner: string;
    fencingToken: number;
    result: Record<string, unknown>;
  },
): Promise<boolean> {
  const { data, error } = await service.rpc("complete_brain_action", {
    p_action_id: input.actionId,
    p_lease_owner: input.leaseOwner,
    p_fencing_token: input.fencingToken,
    p_result: input.result,
  });

  if (error) throw dbError("Failed to complete action", error);
  return data === true;
}

export async function failAction(
  service: SupabaseClient,
  input: {
    actionId: string;
    leaseOwner: string;
    fencingToken: number;
    error: string;
  },
): Promise<boolean> {
  const { data, error } = await service.rpc("fail_brain_action", {
    p_action_id: input.actionId,
    p_lease_owner: input.leaseOwner,
    p_fencing_token: input.fencingToken,
    p_error: input.error.slice(0, 500),
  });

  if (error) throw dbError("Failed to mark action failed", error);
  return data === true;
}

export async function markActionUncertain(
  service: SupabaseClient,
  input: {
    actionId: string;
    leaseOwner: string;
    fencingToken: number;
    reason: string;
  },
): Promise<boolean> {
  const { data, error } = await service.rpc("mark_brain_action_uncertain", {
    p_action_id: input.actionId,
    p_lease_owner: input.leaseOwner,
    p_fencing_token: input.fencingToken,
    p_reason: input.reason.slice(0, 500),
  });

  if (error) throw dbError("Failed to mark action uncertain", error);
  return data === true;
}
