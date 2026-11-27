import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

const windows = z.enum(["24h", "7d", "30d"]);
const gatewayId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/);
const usagePage = z.object({
  data: z.array(z.object({
    id: gatewayId, cost_usd: z.number().nonnegative(),
    estimated_cost_usd: z.number().nonnegative(), pricing_known: z.boolean(),
  })).max(200),
  next_cursor: z.object({ cursor_ts: z.string(), cursor_id: z.string(), cursor_after: z.string() }).nullable(),
});

export function toNanoUsd(usd: number): string {
  const nanos = Math.round(usd * 1_000_000_000);
  if (!Number.isSafeInteger(nanos) || nanos < 0 || nanos / 1_000_000_000 !== usd) {
    throw new Error("Gateway cost cannot be represented exactly in nano-USD.");
  }
  return String(nanos);
}

export async function readSettledCosts(key: string, window: z.infer<typeof windows>, pageLimit: number, fetcher: typeof fetch = fetch) {
  if (!Number.isInteger(pageLimit) || pageLimit < 1 || pageLimit > 10) throw new Error("Usage page limit must be between 1 and 10.");
  let cursor: z.infer<typeof usagePage>["next_cursor"] = null;
  const records = new Map<string, { gateway_request_id: string; cost_nano_usd: string | null; has_external_estimate: boolean }>();
  const seen = new Set<string>();
  let pages = 0;

  do {
    const url = new URL("https://api.experientiallabs.ai/api/v1/usage");
    url.search = new URLSearchParams({ window, limit: "200", ...cursor }).toString();
    let response: Response;
    try {
      response = await fetcher(url, {
        method: "GET", headers: { authorization: `Bearer ${key}` }, redirect: "error",
        signal: AbortSignal.timeout(8000), cache: "no-store",
      });
    } catch {
      throw new Error("Experiential settled usage read failed.");
    }
    if (!response.ok) throw new Error(`Experiential settled usage read returned HTTP ${response.status}.`);
    const page = usagePage.safeParse(await response.json().catch(() => undefined));
    if (!page.success) throw new Error("Experiential returned an invalid settled usage page.");

    for (const row of page.data.data) {
      const id = gatewayId.parse(row.id.replace(/^gen-/, ""));
      const record = {
        gateway_request_id: id,
        cost_nano_usd: row.pricing_known ? toNanoUsd(row.cost_usd) : null,
        has_external_estimate: row.estimated_cost_usd > 0,
      };
      const earlier = records.get(id);
      if (earlier && (earlier.cost_nano_usd !== record.cost_nano_usd || earlier.has_external_estimate !== record.has_external_estimate)) {
        throw new Error("Experiential returned conflicting costs for one request.");
      }
      records.set(id, record);
    }
    cursor = page.data.next_cursor;
    if (cursor) {
      const position = JSON.stringify(cursor);
      if (seen.has(position)) throw new Error("Experiential repeated a settled usage cursor.");
      seen.add(position);
    }
    pages++;
  } while (cursor && pages < pageLimit);

  return { records: [...records.values()], pages, morePages: cursor !== null };
}

async function main() {
  const org = z.uuid().safeParse(process.argv[2]);
  const window = windows.safeParse(process.argv[3] ?? "7d");
  const maxPages = Number(process.argv[4] ?? 5);
  if (!org.success || !window.success || !Number.isInteger(maxPages) || maxPages < 1 || maxPages > 10) {
    throw new Error("Usage: node scripts/sync-provider-costs.ts WORKSPACE_UUID [24h|7d|30d] [1–10]");
  }
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const key = process.env.EXPLABS_API_KEY?.trim();
  if (!base || !service || !key) throw new Error("Set the existing Supabase and Experiential Labs credentials in the environment.");
  const client = createClient(base, service, { auth: { autoRefreshToken: false, persistSession: false } });

  const { records, pages, morePages } = await readSettledCosts(key, window.data, maxPages);
  let matched = 0;
  let imported = 0;
  if (records.length) {
    const match = await client.rpc("match_provider_cost_ids", { p_org: org.data, p_ids: records.map((row) => row.gateway_request_id) })
      .abortSignal(AbortSignal.timeout(8000));
    if (match.error) throw new Error(`Supabase attribution check failed (HTTP ${match.status}).`);
    const ids = new Set(z.array(gatewayId).parse(match.data));
    const scoped = records.filter((row) => ids.has(row.gateway_request_id));
    matched = scoped.length;
    if (matched) {
      const saved = await client.rpc("import_provider_costs", { p_org: org.data, p_events: scoped })
        .abortSignal(AbortSignal.timeout(8000));
      if (saved.error) throw new Error(`Supabase cost import failed (HTTP ${saved.status}).`);
      imported = z.number().int().nonnegative().parse(saved.data);
    }
  }
  console.log(JSON.stringify({ pages, inspected: records.length, matched, imported, more_pages: morePages }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof z.ZodError ? "Invalid cost review data." : error instanceof Error ? error.message : "Cost import failed.");
    process.exitCode = 1;
  });
}
