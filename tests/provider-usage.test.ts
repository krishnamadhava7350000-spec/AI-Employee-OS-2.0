import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ProviderUsageReport } from "@/lib/data/analytics";
import { recordProviderUsage } from "@/lib/data/provider-usage";
import { embedTexts } from "@/lib/knowledge/embed";
import { resetProviderCache } from "@/lib/providers";
import { asService, asUser, createOrg, createTestDb, TEST_USERS } from "./helpers/db";
import { FakeSupabase } from "./helpers/fake-supabase";

describe("Provider usage database", () => {
  let db: PGlite;
  let org: string;
  let otherOrg: string;
  let otherEmployee: string;

  beforeAll(async () => {
    db = await createTestDb();
    org = await asUser(db, TEST_USERS.alice, () => createOrg(db, "Usage workspace", "usage-workspace"));
    otherOrg = await asUser(db, TEST_USERS.carol, () => createOrg(db, "Other workspace", "other-workspace"));
    await db.query("insert into public.memberships (organization_id, user_id) values ($1, $2)", [org, TEST_USERS.bob]);
    const { rows } = await db.query<{ id: string }>(
      `insert into public.ai_employees (organization_id, name, role_title, persona, created_by)
       values ($1, 'Other employee', 'Support', 'Answer questions briefly', $2) returning id`, [otherOrg, TEST_USERS.carol],
    );
    otherEmployee = rows[0]!.id;
  }, 60_000);

  afterAll(async () => { await db?.close(); });

  const insert = (organization: string, request: string, input: number | null, output: number | null, employee?: string) => db.query(
    `insert into public.provider_usage_events (organization_id, request_id, kind, part, provider, model, input_tokens, output_tokens, employee_id)
     values ($1, $2, 'chat', 0, 'experiential-labs', 'gpt-6-luna:free', $3, $4, $5)
     on conflict (organization_id, request_id, kind, part) do nothing`, [organization, request, input, output, employee ?? null],
  );

  it("deduplicates writes and preserves zero, unknown tokens, and coverage", async () => {
    const request = randomUUID();
    await asService(db, async () => {
      expect((await insert(org, request, 0, 4)).affectedRows).toBe(1);
      expect((await insert(org, request, 100, 100)).affectedRows).toBe(0);
      await insert(org, randomUUID(), null, 2);
      await insert(otherOrg, request, 900, 900, otherEmployee);
      await expect(insert(org, randomUUID(), 1, 1, otherEmployee)).rejects.toMatchObject({ code: "23503" });
    });
    const { rows } = await asUser(db, TEST_USERS.alice, () => db.query<{ usage: ProviderUsageReport }>(
      "select public.workspace_provider_usage($1, 7) as usage", [org],
    ));
    expect(rows[0]!.usage).toMatchObject([{
      model: "gpt-6-luna:free", responses: 2, input_reported: 1, input_tokens: 0, output_reported: 2, output_tokens: 6,
    }]);
  });

  it("denies raw reads, authenticated writes, and cross-workspace reports", async () => {
    await expect(asUser(db, TEST_USERS.alice, () => db.query("select * from public.provider_usage_events"))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, TEST_USERS.alice, () => insert(org, randomUUID(), 1, 1))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, TEST_USERS.alice, () => db.query("select public.workspace_provider_usage($1, 7)", [otherOrg]))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, TEST_USERS.bob, () => db.query("select public.workspace_provider_usage($1, 7)", [org]))).rejects.toMatchObject({ code: "42501" });
  });

  it("provides a bounded workspace sample only to the server role", async () => {
    const sql = "select * from public.provider_usage_reconciliation_sample($1, $2)";
    await expect(asUser(db, TEST_USERS.alice, () => db.query(sql, [org, 1]))).rejects.toMatchObject({ code: "42501" });
    await asService(db, async () => {
      await db.query(`insert into public.provider_usage_events (organization_id, request_id, kind, part, provider, model, gateway_request_id, input_tokens)
        values ($1, $2, 'knowledge_query', 0, 'experiential-labs', 'embedding-model', 'request-example', 16)`, [org, randomUUID()]);
      expect((await db.query(sql, [org, 1])).rows).toEqual([
        { gateway_request_id: "request-example", kind: "knowledge_query", input_tokens: 16, output_tokens: null },
      ]);
      expect((await db.query(sql, [otherOrg, 1])).rows[0]).not.toMatchObject({ gateway_request_id: "request-example" });
      await expect(db.query(sql, [org, 26])).rejects.toMatchObject({ code: "22023" });
    });
  });
});

describe("Provider usage recording", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); resetProviderCache(); });

  it("records validated metadata only and ignores duplicate reports for the same operation", async () => {
    const fake = new FakeSupabase();
    const organizationId = randomUUID();
    const request = randomUUID();
    const scope = { organizationId, service: fake as unknown as SupabaseClient };
    const sample = { providerId: "experiential-labs", model: "bad identifier", gatewayRequestId: "request-example", usage: { inputTokens: -1, outputTokens: 0 }, text: "private text" };
    await recordProviderUsage(scope, request, "chat", [sample]);
    await recordProviderUsage(scope, request, "chat", [sample]);
    const rows = fake.table("provider_usage_events");
    expect(rows).toMatchObject([{ model: "unknown", gateway_request_id: "request-example", input_tokens: null, output_tokens: 0 }]);
    expect(rows[0]).not.toHaveProperty("text");
  });

  it("preserves token recording while the added request ID column is unavailable", async () => {
    const upsert = vi.fn()
      .mockReturnValueOnce({ abortSignal: async () => ({ error: { code: "PGRST204", message: "Missing 'gateway_request_id' column" } }) })
      .mockReturnValueOnce({ abortSignal: async () => ({ error: null }) });
    const service = { from: () => ({ upsert }) } as unknown as SupabaseClient;
    await recordProviderUsage({ organizationId: randomUUID(), service }, randomUUID(), "chat", [
      { model: "fixture", providerId: "experiential-labs", gatewayRequestId: "request-example", usage: { inputTokens: 3 } },
    ]);
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(upsert.mock.calls[0]?.[0][0]).toMatchObject({ gateway_request_id: "request-example" });
    expect(upsert.mock.calls[1]?.[0][0]).not.toHaveProperty("gateway_request_id");
  });

  it("keeps reported usage from a completed embedding batch if a later batch fails", async () => {
    vi.stubEnv("EXPLABS_API_KEY", "fixture-only");
    vi.stubEnv("EXPLABS_BASE_URL", "https://api.experientiallabs.ai/v1");
    vi.stubEnv("EXPLABS_AUTO_SWITCH", "false");
    vi.stubEnv("EMBEDDING_DIMENSIONS", "1536");
    const fetchSpy = vi.fn().mockResolvedValueOnce(Response.json({
      model: "actual-embedding-model", usage: { prompt_tokens: 128 },
      data: Array.from({ length: 64 }, (_, index) => ({ index, embedding: Array(1536).fill(0) })),
    }, { headers: { "x-request-id": "embedding-fixture-id" } })).mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchSpy);
    const fake = new FakeSupabase();
    const scope = { organizationId: randomUUID(), service: fake as unknown as SupabaseClient };
    await expect(embedTexts(Array(65).fill("fixture"), randomUUID(), scope, "knowledge_indexing")).rejects.toThrow(/503/);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fake.table("provider_usage_events")).toMatchObject([{
      kind: "knowledge_indexing", part: 0, model: "actual-embedding-model", input_tokens: 128, output_tokens: null,
      gateway_request_id: "embedding-fixture-id",
    }]);
  });
});
