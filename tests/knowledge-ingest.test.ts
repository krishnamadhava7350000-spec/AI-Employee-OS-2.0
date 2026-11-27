import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ingestKnowledge } from "@/lib/knowledge/ingest";
import { resetProviderCache } from "@/lib/providers";
import { FakeSupabase } from "./helpers/fake-supabase";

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

function fixture(fake: FakeSupabase) {
  return { supabase: fake as unknown as SupabaseClient, organizationId: "workspace", title: "Catalog",
    text: "The red sari costs 200 rupees.", sourceType: "text" as const };
}

it("does not create a document when the gateway preflight blocks indexing", async () => {
  const fake = new FakeSupabase();
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ data: { limit: null, limit_remaining: null } }));
  vi.stubGlobal("fetch", fetcher);
  await expect(ingestKnowledge(fixture(fake))).rejects.toMatchObject({ code: "configuration" });
  expect(fake.table("knowledge_documents")).toHaveLength(0);
  expect(fetcher.mock.calls[0]?.[1]?.method).toBe("GET");
  expect(fetcher).toHaveBeenCalledOnce();
});

it("allows a deliberate retry on the same document after a dispatch-time budget rejection", async () => {
  const fake = new FakeSupabase();
  const budget = () => Response.json({ data: { limit: 5, limit_remaining: 1 } });
  const fetcher = vi.fn()
    .mockResolvedValueOnce(budget()).mockResolvedValueOnce(budget())
    .mockResolvedValueOnce(Response.json({ error: { code: "budget_exceeded" } }, { status: 402 }))
    .mockResolvedValueOnce(budget()).mockResolvedValueOnce(budget())
    .mockResolvedValueOnce(Response.json({ data: [{ index: 0, embedding: Array(1536).fill(0) }] }));
  vi.stubGlobal("fetch", fetcher);
  await expect(ingestKnowledge(fixture(fake))).rejects.toThrow("HTTP 402");
  const [failed] = fake.table("knowledge_documents");
  expect(failed?.status).toBe("failed");
  const retried = await ingestKnowledge(fixture(fake));
  expect(retried).toMatchObject({ documentId: failed?.id, duplicate: false, chunkCount: 1 });
  expect(fake.table("knowledge_documents")).toMatchObject([{ id: failed?.id, status: "ready" }]);
  expect(fake.table("knowledge_chunks")).toHaveLength(1);
  expect((await ingestKnowledge(fixture(fake))).duplicate).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(6);
});
