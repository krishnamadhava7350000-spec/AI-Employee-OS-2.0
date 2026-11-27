import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

const tokenCount = z.number().int().nonnegative();
const sampleSchema = z.array(z.object({
  gateway_request_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/).nullable(),
  kind: z.enum(["chat", "knowledge_query", "knowledge_indexing"]),
  input_tokens: tokenCount.nullable(),
  output_tokens: tokenCount.nullable(),
})).max(25);
const generationSchema = z.object({ data: z.object({
  id: z.string(), finish_reason: z.string().nullable(),
  tokens_prompt: tokenCount, tokens_completion: tokenCount,
}) });

export async function reconcileUsageSample(sample: unknown, key: string, fetcher: typeof fetch = fetch) {
  const rows = sampleSchema.parse(sample);
  const summary = { sampled: rows.length, matched: 0, differences: 0, missing_app_counts: 0, unlinked: 0,
    settlement_unavailable: 0, gateway_not_completed: 0 };

  for (const row of rows) {
    const id = row.gateway_request_id;
    if (!id) {
      summary.unlinked++;
      continue;
    }

    const url = new URL("https://api.experientiallabs.ai/api/v1/generation");
    url.searchParams.set("id", id);
    let response: Response;
    try {
      response = await fetcher(url, { method: "GET", headers: { authorization: `Bearer ${key}` },
        redirect: "error", signal: AbortSignal.timeout(5000) });
    } catch {
      throw new Error("Experiential usage read failed. No retry was sent.");
    }
    if (response.status === 404) {
      summary.settlement_unavailable++;
      continue;
    }
    if (!response.ok) throw new Error(`Experiential usage read returned HTTP ${response.status}.`);

    const reply = generationSchema.safeParse(await response.json().catch(() => undefined));
    if (!reply.success || (reply.data.data.id !== id && reply.data.data.id !== `gen-${id}`)) {
      throw new Error("Experiential returned an unexpected usage record.");
    }

    const generation = reply.data.data;
    if (generation.finish_reason !== "stop") {
      summary.gateway_not_completed++;
    } else if ((row.input_tokens !== null && row.input_tokens !== generation.tokens_prompt) ||
      (row.kind === "chat" && row.output_tokens !== null && row.output_tokens !== generation.tokens_completion)) {
      summary.differences++;
    } else if (row.input_tokens === null || (row.kind === "chat" && row.output_tokens === null)) {
      summary.missing_app_counts++;
    } else {
      summary.matched++;
    }
  }
  return summary;
}

async function main() {
  const org = z.uuid().safeParse(process.argv[2]);
  const limit = Number(process.argv[3] ?? 10);
  if (!org.success || !Number.isInteger(limit) || limit < 1 || limit > 25) {
    throw new Error("Usage: node scripts/reconcile-provider-usage.ts WORKSPACE_UUID [1–25]");
  }

  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const key = process.env.EXPLABS_API_KEY?.trim();
  if (!base || !service || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and EXPLABS_API_KEY in the environment.");

  const client = createClient(base, service, { auth: { autoRefreshToken: false, persistSession: false } });
  const sample = await client.rpc("provider_usage_reconciliation_sample", { p_org: org.data, p_limit: limit })
    .abortSignal(AbortSignal.timeout(8000));
  if (sample.error) throw new Error(`Supabase usage sample failed (HTTP ${sample.status}).`);
  console.log(JSON.stringify(await reconcileUsageSample(sample.data, key), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof z.ZodError ? "Invalid Supabase usage sample." : error instanceof Error ? error.message : "Usage reconciliation failed.");
    process.exitCode = 1;
  });
}
