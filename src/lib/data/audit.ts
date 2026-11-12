import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logging/logger";

export type AuditActorType = "user" | "system" | "customer" | "provider";

export type AuditEventInput = {
  organizationId: string;
  actorType: AuditActorType;
  actorId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
};

export type AuditEventRecord = {
  id: string;
  actorType: AuditActorType;
  actorId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

/**
 * Best effort: an audit outage must not turn a verified action into a failed
 * one, but it is logged loudly. Metadata must never include message content,
 * credentials or raw customer identifiers.
 */
export async function recordAuditEvent(
  service: SupabaseClient,
  input: AuditEventInput,
): Promise<void> {
  const { error } = await service.from("audit_events").insert({
    organization_id: input.organizationId,
    actor_type: input.actorType,
    actor_id: input.actorId ?? null,
    action: input.action.slice(0, 80),
    target_type: input.targetType ?? null,
    target_id: input.targetId ?? null,
    metadata: input.metadata ?? {},
  });

  if (error) {
    logger.error("audit.write_failed", {
      organizationId: input.organizationId,
      action: input.action,
      error,
    });
  }
}

type AuditRow = {
  id: string;
  actor_type: string;
  actor_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  metadata: unknown;
  created_at: string;
};

export async function listAuditEvents(
  supabase: SupabaseClient,
  organizationId: string,
  limit = 50,
): Promise<AuditEventRecord[]> {
  const { data, error } = await supabase
    .from("audit_events")
    .select(
      "id, actor_type, actor_id, action, target_type, target_id, metadata, created_at",
    )
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100));

  if (error) {
    throw new AppError("internal", "Failed to load audit events", {
      cause: error,
    });
  }

  return ((data ?? []) as unknown as AuditRow[]).map((row) => ({
    id: row.id,
    actorType: row.actor_type as AuditActorType,
    actorId: row.actor_id,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    metadata:
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : {},
    createdAt: row.created_at,
  }));
}
