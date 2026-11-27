import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/logging/logger";
import type { ProviderUsageSample } from "@/lib/providers/types";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

export type UsageScope = {
  organizationId: string;
  employeeId?: string;
  service?: SupabaseClient;
};

export const USAGE_KINDS = ["chat", "knowledge_query", "knowledge_indexing"] as const;
export type UsageKind = typeof USAGE_KINDS[number];
export const USAGE_KIND_LABELS: Record<UsageKind, string> = {
  chat: "Chat", knowledge_query: "Knowledge lookup", knowledge_indexing: "Knowledge indexing",
};

function reportedTokens(value: number | undefined) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2_147_483_647 ? value : null;
}

function safeIdentifier(value: string) {
  return /^[A-Za-z0-9][A-Za-z0-9._/:-]{0,127}$/.test(value) ? value : "unknown";
}

export async function recordProviderUsage(scope: UsageScope, requestId: string, kind: UsageKind, samples: ProviderUsageSample[]) {
  if (!samples.length) return;

  try {
    const service = scope.service ?? createSupabaseServiceClient();
    const signal = AbortSignal.timeout(2000);
    const rows = samples.map((sample, part) => ({
      organization_id: scope.organizationId,
      employee_id: scope.employeeId ?? null,
      request_id: requestId,
      kind,
      part,
      provider: safeIdentifier(sample.providerId),
      model: safeIdentifier(sample.model),
      input_tokens: reportedTokens(sample.usage?.inputTokens),
      output_tokens: kind === "chat" ? reportedTokens(sample.usage?.outputTokens) : null,
    }));
    const write = (values: typeof rows) => service.from("provider_usage_events")
      .upsert(values, { onConflict: "organization_id,request_id,kind,part", ignoreDuplicates: true })
      .abortSignal(signal);
    const linked = rows.map((row, part) => {
      const id = samples[part]?.gatewayRequestId;
      return id ? { ...row, gateway_request_id: id } : row;
    });
    let { error } = await write(linked);
    if (error?.code === "PGRST204" && error.message.includes("'gateway_request_id'")) {
      // Preserve the original token metering until the new column is visible.
      ({ error } = await write(rows));
    }
    if (!error) return;
  } catch {
    // Usage recording must not discard a successful reply or document.
  }
  logger.warn("provider.usage_recording_failed", { requestId, organizationId: scope.organizationId, kind });
}
