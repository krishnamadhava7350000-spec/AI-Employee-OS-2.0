import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { USAGE_KINDS } from "./provider-usage";

const count = z.number().int().nonnegative();
const reviewSchema = z.object({
  month_start: z.iso.date(),
  activity: z.array(z.object({
    kind: z.enum(USAGE_KINDS), recorded: count, settled: count, priced: count, external_estimates: count,
    charged_nano_usd: z.string().regex(/^\d+$/).nullable(),
  })),
});

export function formatNanoUsd(amount: bigint) {
  const whole = (amount / 1_000_000_000n).toLocaleString("en-US");
  const decimal = (amount % 1_000_000_000n).toString().padStart(9, "0").replace(/0+$/, "").padEnd(2, "0");
  return `USD ${whole}.${decimal}`;
}

export async function getBillingReview(client: SupabaseClient, organizationId: string, period: "current" | "previous") {
  const result = await client.rpc("workspace_provider_cost_review", { p_org: organizationId, p_month: period })
    .abortSignal(AbortSignal.timeout(8000));
  if (result.error) return { data: null, migrationMissing: result.error.code === "PGRST202" };
  const parsed = reviewSchema.safeParse(result.data);
  return { data: parsed.success ? parsed.data : null, migrationMissing: false };
}
