import "server-only";

import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChatTool } from "@/lib/providers/types";
import { ToolOutcomeUnknownError } from "@/lib/errors";
import { bookCalendarSlot, checkCalendarSlot } from "@/lib/calendar/booking";
import { TOOL_NAMES, type ToolName } from "./tool-names";

export type ToolContext = {
  service: SupabaseClient;
  organizationId: string;
  employeeId: string;
  conversationId: string;
  idempotencyKey: string;
  sessionId?: string;
};

export type ToolExecution = {
  verified: boolean;
  summary: string;
  reference?: string;
  data?: Record<string, unknown>;
};

export type ToolDefinition = {
  name: ToolName;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
  schema: z.ZodType<Record<string, unknown>>;
  requiresConfirmation: boolean;
  public: boolean;
  summarize: (args: Record<string, unknown>, organizationId: string) => string;
  binding?: (organizationId: string) => string | undefined;
  execute: (
    context: ToolContext,
    args: Record<string, unknown>,
  ) => Promise<ToolExecution>;
};

const handoffSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, "Give a short reason")
      .max(300, "Keep the reason under 300 characters"),
    contact: z
      .string()
      .trim()
      .min(3, "Contact details are too short")
      .max(120, "Contact details are too long")
      .optional(),
  })
  .strict();

async function findHandoff(
  context: ToolContext,
): Promise<{ id: string } | null> {
  const { data, error } = await context.service
    .from("handoffs")
    .select("id")
    .eq("organization_id", context.organizationId)
    .eq("idempotency_key", context.idempotencyKey)
    .maybeSingle();

  if (error) return null;
  return data ? { id: String(data.id) } : null;
}

async function executeHandoff(
  context: ToolContext,
  rawArgs: Record<string, unknown>,
): Promise<ToolExecution> {
  const args = handoffSchema.parse(rawArgs);

  const { data, error } = await context.service
    .from("handoffs")
    .insert({
      organization_id: context.organizationId,
      employee_id: context.employeeId,
      conversation_id: context.conversationId,
      reason: args.reason,
      contact: args.contact ?? null,
      idempotency_key: context.idempotencyKey,
    })
    .select("id")
    .abortSignal(AbortSignal.timeout(8000))
    .maybeSingle();

  if (error) {
    // A duplicate means this idempotency key already produced a row: that is
    // authoritative proof the action completed, even if the first response
    // was lost.
    if (error.code === "23505") {
      const existing = await findHandoff(context);
      if (existing) {
        return {
          verified: true,
          summary: "A teammate has already been notified and will follow up.",
          reference: existing.id.slice(0, 8),
        };
      }
    }

    if (error.name === "AbortError" || /timeout|aborted/i.test(error.message)) {
      const existing = await findHandoff(context);
      if (existing) {
        return {
          verified: true,
          summary: "A teammate has been notified and will follow up.",
          reference: existing.id.slice(0, 8),
        };
      }
      throw new ToolOutcomeUnknownError(
        "Handoff request timed out and could not be reconciled",
      );
    }

    throw error;
  }

  if (!data?.id) {
    const existing = await findHandoff(context);
    if (existing) {
      return {
        verified: true,
        summary: "A teammate has been notified and will follow up.",
        reference: existing.id.slice(0, 8),
      };
    }
    throw new ToolOutcomeUnknownError("Handoff insert returned no row");
  }

  return {
    verified: true,
    summary: "A teammate has been notified and will follow up.",
    reference: String(data.id).slice(0, 8),
    data: { handoffId: String(data.id) },
  };
}

export const TOOLS: Record<ToolName, ToolDefinition> = {
  check_calendar_slot: checkCalendarSlot,
  book_calendar_slot: bookCalendarSlot,
  request_human_handoff: {
    name: "request_human_handoff",
    label: "Request a human handoff",
    description:
      "Record a request for a person to follow up with the customer. Use only when the customer requests a human follow-up or accepts an offer of follow-up. Requires the customer's explicit confirmation.",
    parameters: {
      type: "object",
      properties: {
        reason: {
          type: "string",
          description: "Short reason for the handoff",
          minLength: 5,
          maxLength: 300,
        },
        contact: {
          type: "string",
          description:
            "Optional email or phone the customer wants the team to use",
          minLength: 3,
          maxLength: 120,
        },
      },
      required: ["reason"],
      additionalProperties: false,
    },
    schema: handoffSchema as unknown as z.ZodType<Record<string, unknown>>,
    requiresConfirmation: true,
    public: true,
    summarize: (args) => {
      const reason = typeof args.reason === "string" ? args.reason : "";
      return `A teammate will be asked to follow up. Reason: ${reason.slice(0, 180)}`;
    },
    execute: executeHandoff,
  },
};

export function getToolDefinition(name: string): ToolDefinition | null {
  return (TOOL_NAMES as readonly string[]).includes(name)
    ? TOOLS[name as ToolName]
    : null;
}

export function listToolsForEmployee(
  allowedTools: string[],
  organizationId: string,
  channel: "web" | "internal" | "phone",
): ChatTool[] {
  return TOOL_NAMES.filter((name) => {
    const tool = TOOLS[name];
    if (!allowedTools.includes(name) || (tool.binding && !tool.binding(organizationId))) return false;
    return channel === "internal" || tool.public;
  }).map((name) => ({
    name: TOOLS[name].name,
    description: TOOLS[name].description,
    parameters: TOOLS[name].parameters,
  }));
}
