import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ingestKnowledge } from "@/lib/knowledge/ingest";
import { resetProviderCache } from "@/lib/providers";
import { createClient } from "@supabase/supabase-js";
import { createTestDb, createOrg, asUser, TEST_USERS } from "./helpers/db";

let db: Awaited<ReturnType<typeof createTestDb>>;
let org: string;
let client: SupabaseClient;
const owner = <T,>(action: () => Promise<T>) => asUser(db, TEST_USERS.alice, action);

beforeAll(async () => {
  db = await createTestDb();
  org = await owner(() => createOrg(db, "Index tests", "knowledge-index"));
  // PGlite executes the production migrations and routines; this transport
  // translates only the Supabase client requests used by the ingester.
  client = createClient("https://fixture.invalid", "unused", {
    auth: { persistSession: false },
    global: { fetch: async (input, init) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      if (url.pathname === "/rest/v1/knowledge_documents" && req.method === "GET") {
        const equals = (key: string) => url.searchParams.get(key)?.replace(/^eq\./, "");
        const result = await owner(() => db.query(
          "select id, status, chunk_count, embedding_model from public.knowledge_documents where organization_id=$1 and checksum=$2",
          [equals("organization_id"), equals("checksum")],
        ));
        return Response.json(result.rows);
      }
      const name = url.pathname.split("/").pop();
      const args = await req.json();
      const calls: Record<string, [string, unknown[]]> = {
        claim_knowledge_index: ["select public.claim_knowledge_index($1,$2,$3,$4,$5,$6,$7,$8) as result",
          [args.p_org,args.p_title,args.p_source,JSON.stringify(args.p_file),args.p_checksum,args.p_content,args.p_model,args.p_run]],
        stage_knowledge_batch: ["select public.stage_knowledge_batch($1,$2,$3,$4,$5) as result",
          [args.p_org,args.p_doc,args.p_run,args.p_first,JSON.stringify(args.p_items)]],
        finish_knowledge_index: ["select public.finish_knowledge_index($1,$2,$3,$4,$5) as result",
          [args.p_org,args.p_doc,args.p_run,args.p_model,args.p_count]],
        abort_knowledge_index: ["select public.abort_knowledge_index($1,$2,$3,$4) as result",
          [args.p_org,args.p_doc,args.p_run,args.p_message]],
      };
      if (!name || !calls[name]) throw new Error("Unexpected test RPC");
      const [sql, values] = calls[name];
      const result = await owner(() => db.query<{result: unknown}>(sql,values));
      return Response.json(result.rows[0]!.result);
    } },
  });
});
afterAll(async () => { await db.close(); });

vi.mock("@/lib/data/provider-usage", () => ({ recordProviderUsage: vi.fn() }));

beforeEach(() => {
  vi.stubEnv("EXPLABS_API_KEY", "fixture-only");
  vi.stubEnv("EXPLABS_MODEL", "gpt-6-luna");
  vi.stubEnv("EXPLABS_BASE_URL", "https://api.experientiallabs.ai/v1");
  vi.stubEnv("EXPLABS_AUTO_SWITCH", "false");
  vi.stubEnv("EXPLABS_MAX_KEY_SPEND_USD", "5");
  vi.stubEnv("EMBEDDING_DIMENSIONS", "1536");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); resetProviderCache(); });

function fixture() {
  return { supabase: client, organizationId: org, title: "Catalog",
    text: "The red sari costs 200 rupees.", sourceType: "text" as const };
}

it("does not create a document when the gateway preflight blocks indexing", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ data: { limit: null, limit_remaining: null } }));
  vi.stubGlobal("fetch", fetcher);
  await expect(ingestKnowledge(fixture())).rejects.toMatchObject({ code: "configuration" });
  expect((await db.query("select * from knowledge_documents")).rows).toHaveLength(0);
  expect(fetcher.mock.calls[0]?.[1]?.method).toBe("GET");
  expect(fetcher).toHaveBeenCalledOnce();
});

it("allows a deliberate retry on the same document after a dispatch-time budget rejection", async () => {
  const budget = () => Response.json({ data: { limit: 5, limit_remaining: 1 } });
  const fetcher = vi.fn()
    .mockResolvedValueOnce(budget()).mockResolvedValueOnce(budget())
    .mockResolvedValueOnce(Response.json({ error: { code: "budget_exceeded" } }, { status: 402 }))
    .mockResolvedValueOnce(budget()).mockResolvedValueOnce(budget())
    .mockResolvedValueOnce(Response.json({ data: [{ index: 0, embedding: Array(1536).fill(0) }] }));
  vi.stubGlobal("fetch", fetcher);
  await expect(ingestKnowledge(fixture())).rejects.toThrow("HTTP 402");
  const [failed] = (await db.query<{ id: string; status: string }>("select * from knowledge_documents")).rows;
  expect(failed?.status).toBe("failed");
  const retried = await ingestKnowledge(fixture());
  expect(retried).toMatchObject({ documentId: failed?.id, duplicate: false, chunkCount: 1 });
  expect((await db.query("select * from knowledge_documents")).rows).toMatchObject([{ id: failed?.id, status: "ready" }]);
  expect((await db.query("select * from knowledge_chunks")).rows).toHaveLength(1);
  expect((await ingestKnowledge(fixture())).duplicate).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(6);
});

it("reclaims an expired run and preserves the old index until its replacement commits", async () => {
  const claim = async (run: string, model: string) => owner(async () => {
    const response = await db.query<{ claim: { id: string; state: string } }>(
      `select public.claim_knowledge_index($1,'Hours','text','{}',repeat('f',64),
         'The library closes at six on Saturdays.',$2,$3) as claim`,
      [org, model, run],
    );
    return response.rows[0]!.claim;
  });
  const stale = crypto.randomUUID();
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  const { id } = await claim(stale, "old-model");
  const stage = (run: string) => owner(async () => {
    const payload = [{ content: "The library closes at six on Saturdays.", token_count: 10,
      embedding: JSON.stringify([1, ...Array(1535).fill(0)]) }];
    const result = await db.query<{ ok: boolean }>(
      "select public.stage_knowledge_batch($1,$2,$3,0,$4) as ok", [org, id, run, JSON.stringify(payload)],
    );
    return result.rows[0]!.ok;
  });
  const finish = (run: string, model: string) => owner(async () => {
    const result = await db.query<{ ok: boolean }>(
      "select public.finish_knowledge_index($1,$2,$3,$4,1) as ok", [org, id, run, model],
    );
    return result.rows[0]!.ok;
  });
  const visible = async () => (await db.query(
    "select embedding_model from public.knowledge_chunks where document_id=$1", [id],
  )).rows;

  expect(await stage(stale)).toBe(true);
  expect((await claim(first, "old-model")).state).toBe("busy");
  await db.query("update public.knowledge_documents set indexing_expires_at=now()-interval '1 minute' where id=$1", [id]);
  expect(await claim(first, "old-model")).toMatchObject({ state: "claimed", id });
  expect(await stage(stale)).toBe(false);
  expect(await finish(stale, "old-model")).toBe(false);
  expect(await stage(first)).toBe(true);
  expect(await finish(first, "old-model")).toBe(true);
  expect(await claim(second, "new-model")).toMatchObject({ state: "claimed", id });
  expect(await stage(second)).toBe(true);
  expect(await visible()).toEqual([{ embedding_model: "old-model" }]);
  expect(await finish(second, "new-model")).toBe(true);
  expect(await visible()).toEqual([{ embedding_model: "new-model" }]);
});
