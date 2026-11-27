import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

const paise = z.string().regex(/^\d+$/).nullable();
const draftSchema = z.object({
  revision: z.number().int().positive(), chat_input_paise: paise, chat_output_paise: paise,
  embedding_paise: paise, call_minute_paise: paise,
}).nullable();

export const PRICING_ITEMS = [
  { id: "chat_input", label: "Chat input", rateUnit: "per million tokens", quantityUnit: "input tokens", divisor: 1_000_000n, field: "chat_input_paise" },
  { id: "chat_output", label: "Chat output", rateUnit: "per million tokens", quantityUnit: "output tokens", divisor: 1_000_000n, field: "chat_output_paise" },
  { id: "embedding", label: "Embeddings", rateUnit: "per million tokens", quantityUnit: "embedding tokens", divisor: 1_000_000n, field: "embedding_paise" },
  { id: "call", label: "Call time", rateUnit: "per minute", quantityUnit: "call seconds", divisor: 60n, field: "call_minute_paise" },
] as const;

const maxBigint = 9_223_372_036_854_775_807n;

export function parseRupees(value: FormDataEntryValue | null): string | null | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (!text) return null;
  if (!/^\d{1,17}(?:\.\d{1,2})?$/.test(text)) return undefined;
  const [whole = "0", cents = ""] = text.split(".");
  const amount = BigInt(whole) * 100n + BigInt(cents.padEnd(2, "0"));
  return amount > maxBigint ? undefined : amount.toString();
}

export function parseExampleQuantity(value: unknown): bigint | undefined {
  if (value === undefined || value === "") return 0n;
  if (typeof value !== "string" || !/^\d{1,19}$/.test(value)) return undefined;
  const quantity = BigInt(value);
  return quantity > maxBigint ? undefined : quantity;
}

export function rupeeInput(paise: string | null | undefined) {
  if (paise == null) return "";
  const amount = BigInt(paise);
  return `${amount / 100n}.${(amount % 100n).toString().padStart(2, "0")}`;
}

export function formatRupees(amount: bigint) {
  return `₹${(amount / 100n).toLocaleString("en-IN")}.${(amount % 100n).toString().padStart(2, "0")}`;
}

export function exampleCharge(rate: string | null | undefined, quantity: bigint, divisor: bigint) {
  if (quantity === 0n) return 0n;
  if (rate == null) return null;
  return (BigInt(rate) * quantity + divisor / 2n) / divisor;
}

export async function getPricingDraft(client: SupabaseClient, organizationId: string) {
  const result = await client.rpc("workspace_pricing_draft", { p_org: organizationId })
    .abortSignal(AbortSignal.timeout(8000));
  if (result.error) return { draft: null, error: result.error.code === "PGRST202" ? "migration" : "load" };
  const parsed = draftSchema.safeParse(result.data);
  return { draft: parsed.success ? parsed.data : null, error: parsed.success ? null : "load" };
}
