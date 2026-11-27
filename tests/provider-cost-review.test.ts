import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readSettledCosts, toNanoUsd } from "../scripts/sync-provider-costs";
import { formatNanoUsd } from "@/lib/data/billing-review";
import { asService, asUser, createOrg, createTestDb, TEST_USERS } from "./helpers/db";

describe("Gateway cost reader", () => {
  it("reads successive settled pages and preserves exact amounts, unknown prices, and external estimates", async () => {
    const cursor = { cursor_ts: "date", cursor_id: "cursor", cursor_after: "start" };
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ data: [
      { id: "gen-example", cost_usd: 0.004215, estimated_cost_usd: 0, pricing_known: true, real_cost_usd: 3 },
      { id: "unknown", cost_usd: 0, estimated_cost_usd: 0, pricing_known: false },
    ], next_cursor: cursor })).mockResolvedValueOnce(Response.json({ data: [
      { id: "byok", cost_usd: 0, estimated_cost_usd: 0.25, pricing_known: true },
    ], next_cursor: null }));
    const result = await readSettledCosts("fixture-key", "7d", 2, fetcher);
    expect(result).toEqual({ pages: 2, morePages: false, records: [
      { gateway_request_id: "example", cost_nano_usd: "4215000", has_external_estimate: false },
      { gateway_request_id: "unknown", cost_nano_usd: null, has_external_estimate: false },
      { gateway_request_id: "byok", cost_nano_usd: "0", has_external_estimate: true },
    ] });
    expect(fetcher.mock.calls[1]?.[0].searchParams.get("cursor_after")).toBe("start");
    expect(fetcher.mock.calls.map(([, init]) => [init.method, init.redirect])).toEqual([["GET", "error"], ["GET", "error"]]);
  });

  it("flags a bounded partial scan and rejects repeated cursors", async () => {
    const cursor = { cursor_ts: "date", cursor_id: "cursor", cursor_after: "start" };
    const page = () => Response.json({ data: [], next_cursor: cursor });
    expect(await readSettledCosts("fixture-key", "7d", 1, vi.fn(async () => page()))).toMatchObject({ pages: 1, morePages: true });
    await expect(readSettledCosts("fixture-key", "7d", 5, vi.fn(async () => page()))).rejects.toThrow(/repeated/);
    expect(() => toNanoUsd(0.0000000001)).toThrow(/exactly/);
    expect(formatNanoUsd(1n)).toBe("USD 0.000000001");
    expect(formatNanoUsd(9_000_000_000_000_000_000n)).toBe("USD 9,000,000,000.00");
  });
});

describe("Workspace cost review", () => {
  let db: PGlite;
  let org: string;
  let otherOrg: string;
  const match = "select * from public.match_provider_cost_ids($1, $2) as id";
  const load = "select public.import_provider_costs($1, $2) as added";
  const view = "select public.workspace_provider_cost_review($1, $2) as review";

  beforeAll(async () => {
    db = await createTestDb();
    org = await asUser(db, TEST_USERS.alice, () => createOrg(db, "Billing workspace", "billing-workspace"));
    otherOrg = await asUser(db, TEST_USERS.carol, () => createOrg(db, "Other workspace", "other-workspace"));
    await db.query("insert into public.memberships (organization_id, user_id, role) values ($1, $2, 'admin')", [org, TEST_USERS.bob]);
    await db.query(`insert into public.provider_usage_events (organization_id, request_id, kind, part, provider, model, gateway_request_id, recorded_at)
      values ($1, gen_random_uuid(), 'chat', 0, 'experiential-labs', 'model', 'charged', now()),
        ($1, gen_random_uuid(), 'chat', 0, 'experiential-labs', 'model', 'unpriced', now()),
        ($1, gen_random_uuid(), 'chat', 0, 'experiential-labs', 'model', 'unsettled', now()),
        ($1, gen_random_uuid(), 'chat', 0, 'experiential-labs', 'model', 'ambiguous', now()),
        ($1, gen_random_uuid(), 'knowledge_indexing', 0, 'experiential-labs', 'embed', 'estimated', now()),
        ($1, gen_random_uuid(), 'chat', 0, 'experiential-labs', 'model', 'previous', date_trunc('month', now() at time zone 'UTC') at time zone 'UTC' - interval '1 second'),
        ($2, gen_random_uuid(), 'chat', 0, 'experiential-labs', 'model', 'other', now()),
        ($2, gen_random_uuid(), 'chat', 0, 'experiential-labs', 'model', 'ambiguous', now())`, [org, otherOrg]);
  }, 60_000);
  afterAll(async () => { await db?.close(); });

  const settlement = (id: string, amount: string | null, estimate = false) => ({
    gateway_request_id: id, cost_nano_usd: amount, has_external_estimate: estimate,
  });

  it("imports only unambiguous costs for the intended workspace and deduplicates replays", async () => {
    const data = [settlement("charged", "4215000"), settlement("unpriced", null), settlement("estimated", "0", true),
      settlement("ambiguous", "900000"), settlement("other", "8000000000")];
    await asService(db, async () => {
      expect((await db.query<{ id: string }>(match, [org, data.map((row) => row.gateway_request_id)])).rows.map((row) => row.id).sort())
        .toEqual(["charged", "estimated", "unpriced"]);
      expect((await db.query<{ added: number }>(load, [org, JSON.stringify(data)])).rows[0]?.added).toBe(3);
      expect((await db.query<{ added: number }>(load, [org, JSON.stringify([settlement("charged", "0")])])).rows[0]?.added).toBe(0);
    });
    const report = await asUser(db, TEST_USERS.alice, () => db.query(view, [org, "current"]));
    expect(report.rows[0]).toMatchObject({ review: { activity: [
      { kind: "chat", recorded: 4, settled: 2, priced: 1, charged_nano_usd: "4215000" },
      { kind: "knowledge_indexing", recorded: 1, settled: 1, priced: 1, charged_nano_usd: "0", external_estimates: 1 },
    ] } });
    const previous = await asUser(db, TEST_USERS.alice, () => db.query(view, [org, "previous"]));
    expect(previous.rows[0]).toMatchObject({ review: { activity: [
      { kind: "chat", recorded: 1, settled: 0, priced: 0, charged_nano_usd: null },
    ] } });
  });

  it("rejects owner access to another workspace and ordinary admin access to billing records", async () => {
    await expect(asUser(db, TEST_USERS.alice, () => db.query(view, [otherOrg, "current"]))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, TEST_USERS.bob, () => db.query(view, [org, "current"]))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, TEST_USERS.alice, () => db.query(match, [org, ["charged"]]))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, TEST_USERS.alice, () => db.query(load, [org, "[]"]))).rejects.toMatchObject({ code: "42501" });
  });
});
