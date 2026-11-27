import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { USAGE_KINDS } from "./provider-usage";

export const ANALYTICS_PERIODS = [7, 30, 90] as const;
type AnalyticsPeriod = typeof ANALYTICS_PERIODS[number];
const count = z.number().int().nonnegative();
const reportSchema = z.object({
  start_date: z.iso.date(),
  end_date: z.iso.date(),
  days: z.array(z.object({ day: z.iso.date(), web: count, phone: count })),
  employees: z.array(z.object({
    id: z.uuid(), name: z.string(), web: count, phone: count, playground: count,
    verified_actions: count, completed_calls: count, timed_calls: count, call_seconds: count.nullable(),
  })),
});
const usageSchema = z.array(z.object({
  employee_id: z.uuid().nullable(), employee_name: z.string().nullable(),
  kind: z.enum(USAGE_KINDS), provider: z.string(), model: z.string(), responses: count,
  input_reported: count, output_reported: count, input_tokens: count.nullable(), output_tokens: count.nullable(),
}));

export type AnalyticsReport = z.infer<typeof reportSchema>;
export type ProviderUsageReport = z.infer<typeof usageSchema>;

export function parseAnalyticsPeriod(value: unknown): AnalyticsPeriod {
  return ANALYTICS_PERIODS.find((days) => String(days) === value) ?? 30;
}

export async function getWorkspaceAnalytics(client: SupabaseClient, organizationId: string, days: AnalyticsPeriod) {
  const result = await client.rpc("workspace_analytics", { p_org: organizationId, p_days: days })
    .abortSignal(AbortSignal.timeout(8000));
  if (result.error) {
    return { report: null, migrationMissing: result.error.code === "PGRST202" };
  }
  const parsed = reportSchema.safeParse(result.data);
  return { report: parsed.success ? parsed.data : null, migrationMissing: false };
}

export async function getWorkspaceProviderUsage(client: SupabaseClient, organizationId: string, days: AnalyticsPeriod) {
  const result = await client.rpc("workspace_provider_usage", { p_org: organizationId, p_days: days })
    .abortSignal(AbortSignal.timeout(8000));
  if (result.error) return { rows: null, migrationMissing: result.error.code === "PGRST202" };
  const parsed = usageSchema.safeParse(result.data);
  return { rows: parsed.success ? parsed.data : null, migrationMissing: false };
}
