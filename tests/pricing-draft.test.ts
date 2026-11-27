import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exampleCharge, formatRupees, parseExampleQuantity, parseRupees, rupeeInput } from "@/lib/data/pricing-draft";
import { asUser, createOrg, createTestDb, TEST_USERS } from "./helpers/db";

describe("Draft INR calculations", () => {
  it("preserves blank, free, and exact paise values", () => {
    expect(parseRupees("  ")).toBeNull();
    expect(parseRupees("0")).toBe("0");
    expect(parseRupees("12.34")).toBe("1234");
    expect(parseRupees("92233720368547758.07")).toBe("9223372036854775807");
    for (const bad of ["92233720368547758.08", "0.001", "-1", "1e2", "5,000", "₹10"]) {
      expect(parseRupees(bad)).toBeUndefined();
    }
    expect(rupeeInput("350")).toBe("3.50");
  });

  it("prorates example usage with nearest-paise rounding and leaves missing rates unknown", () => {
    expect(exampleCharge("1234", 1_250_000n, 1_000_000n)).toBe(1543n);
    expect(exampleCharge("350", 75n, 60n)).toBe(438n);
    expect(exampleCharge(null, 1n, 60n)).toBeNull();
    expect(exampleCharge(null, 0n, 60n)).toBe(0n);
    expect(exampleCharge("0", 1n, 60n)).toBe(0n);
    expect(formatRupees(1981n)).toBe("₹19.81");
    expect(parseExampleQuantity("9223372036854775808")).toBeUndefined();
    expect(parseExampleQuantity("3.5")).toBeUndefined();
  });
});

describe("Workspace pricing drafts", () => {
  let db: PGlite;
  let org: string;
  let otherOrg: string;
  const get = "select public.workspace_pricing_draft($1) as draft";
  const save = "select public.save_workspace_pricing_draft($1, $2, $3, $4, $5, $6) as saved";

  beforeAll(async () => {
    db = await createTestDb();
    org = await asUser(db, TEST_USERS.alice, () => createOrg(db, "Pricing workspace", "pricing-workspace"));
    otherOrg = await asUser(db, TEST_USERS.carol, () => createOrg(db, "Other workspace", "other-workspace"));
    await db.query("insert into public.memberships (organization_id, user_id, role) values ($1, $2, 'admin')", [org, TEST_USERS.bob]);
  }, 60_000);
  afterAll(async () => { await db?.close(); });

  it("saves draft rates and rejects stale creates and updates", async () => {
    await asUser(db, TEST_USERS.alice, async () => {
      expect((await db.query(get, [org])).rows[0]).toEqual({ draft: null });
      expect((await db.query(save, [org, 0, "1234", "0", null, "350"])).rows[0]).toEqual({ saved: true });
      expect((await db.query(save, [org, 0, "900", null, null, null])).rows[0]).toEqual({ saved: false });
      expect((await db.query(save, [org, 1, "9223372036854775807", "0", null, "350"])).rows[0]).toEqual({ saved: true });
      expect((await db.query(save, [org, 1, "900", null, null, null])).rows[0]).toEqual({ saved: false });
      expect((await db.query(get, [org])).rows[0]).toEqual({ draft: {
        revision: 2, chat_input_paise: "9223372036854775807", chat_output_paise: "0", embedding_paise: null, call_minute_paise: "350",
      } });
      await expect(db.query(save, [org, 2, "-1", null, null, null])).rejects.toMatchObject({ code: "23514" });
    });
  });

  it("reserves the draft and writes for the actual owner of the selected workspace", async () => {
    await expect(asUser(db, TEST_USERS.bob, () => db.query(get, [org]))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, TEST_USERS.bob, () => db.query(save, [org, 2, "400", null, null, null]))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, TEST_USERS.alice, () => db.query(get, [otherOrg]))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, TEST_USERS.alice, () => db.query("select * from public.workspace_pricing_drafts"))).rejects.toMatchObject({ code: "42501" });
    expect((await asUser(db, TEST_USERS.carol, () => db.query(get, [otherOrg]))).rows[0]).toEqual({ draft: null });
  });
});
