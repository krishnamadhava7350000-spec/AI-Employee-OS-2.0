import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createOrg, createTestDb, TEST_USERS } from "./helpers/db";

const save = "select public.save_workspace_pricing_draft($1, $2, $3, $4, $5, $6) as saved";
const approve = "select public.approve_workspace_invoice_prices($1, $2, $3) as approved";
const get = "select public.workspace_invoice_draft($1, $2) as draft";
const list = "select public.workspace_invoice_preparation($1) as preparation";
const prepare = "select public.prepare_workspace_invoice_draft($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as id";

describe("Workspace invoice preparation", () => {
  let db: PGlite;
  let org: string;
  let otherOrg: string;

  beforeAll(async () => {
    db = await createTestDb();
    org = await asUser(db, TEST_USERS.alice, () => createOrg(db, "Invoicing workspace", "invoicing-workspace"));
    otherOrg = await asUser(db, TEST_USERS.carol, () => createOrg(db, "Other workspace", "other-invoice-workspace"));
    await db.query("insert into public.memberships (organization_id, user_id, role) values ($1, $2, 'admin')", [org, TEST_USERS.bob]);
  }, 60_000);
  afterAll(async () => { await db?.close(); });

  it("locks approved rates into an exact draft and handles retries and later rate revisions", async () => {
    await asUser(db, TEST_USERS.alice, async () => {
      const id = randomUUID();
      const args = [org, id, 1, "Example business", "review-oct-01", "2020-10-01", "2020-10-31", "1250000", "1000", "0", "75", true];
      expect((await db.query(list, [org])).rows[0]).toEqual({ preparation: { approved: null, drafts: [] } });
      expect((await db.query(prepare, args)).rows[0]).toEqual({ id: null });
      expect((await db.query(save, [org, 0, "1234", "0", null, "350"])).rows[0]).toEqual({ saved: true });
      expect((await db.query(approve, [org, 1, false])).rows[0]).toEqual({ approved: false });
      expect((await db.query(approve, [org, 2, true])).rows[0]).toEqual({ approved: false });
      expect((await db.query(approve, [org, 1, true])).rows[0]).toEqual({ approved: true });
      expect((await db.query(approve, [org, 1, true])).rows[0]).toEqual({ approved: true });
      await expect(db.query(prepare, args.with(9, "1"))).rejects.toMatchObject({ code: "23514" });
      await expect(db.query(prepare, args.with(11, false))).rejects.toMatchObject({ code: "22023" });
      await expect(db.query(prepare, args.with(6, "2999-10-01"))).rejects.toMatchObject({ code: "22023" });
      expect((await db.query(prepare, args)).rows[0]).toEqual({ id });
      const detail = (await db.query(get, [org, id])).rows[0];
      expect(detail).toMatchObject({ draft: {
        id, pricing_revision: 1, recipient: "Example business", source_reference: "review-oct-01", subtotal_paise: "1981",
        lines: [
          { item: "chat_input", quantity: "1250000", rate_paise: "1234", amount_paise: "1543" },
          { item: "chat_output", quantity: "1000", rate_paise: "0", amount_paise: "0" },
          { item: "call", quantity: "75", rate_paise: "350", amount_paise: "438" },
        ],
      } });
      expect((await db.query(save, [org, 1, "2000", null, null, "500"])).rows[0]).toEqual({ saved: true });
      expect((await db.query(approve, [org, 1, true])).rows[0]).toEqual({ approved: false });
      expect((await db.query(approve, [org, 2, true])).rows[0]).toEqual({ approved: true });
      expect((await db.query(prepare, args.with(1, randomUUID()))).rows[0]).toEqual({ id: null });
      expect((await db.query(prepare, args)).rows[0]).toEqual({ id });
      expect((await db.query(get, [org, id])).rows[0]).toEqual(detail);
      expect((await db.query(list, [org])).rows[0]).toMatchObject({ preparation: {
        approved: { revision: 2, rates: { chat_input: "2000", chat_output: null, embedding: null, call: "500" } },
        drafts: [{ id }],
      } });
    });
  });

  it("denies nonowners through SQL and keeps draft IDs scoped across workspaces", async () => {
    const args = [org, randomUUID(), 2, "Separate business", "other-source", "2020-10-01", "2020-10-31", "1", "0", "0", "0", true];
    const id = args[1];
    await expect(asUser(db, TEST_USERS.bob, () => db.query(list, [org]))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, TEST_USERS.bob, () => db.query(approve, [org, 2, true]))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, TEST_USERS.bob, () => db.query(prepare, args))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, TEST_USERS.carol, () => db.query(get, [org, id]))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, TEST_USERS.alice, () => db.query("select * from public.workspace_invoice_drafts"))).rejects.toMatchObject({ code: "42501" });
    expect((await asUser(db, TEST_USERS.alice, () => db.query(prepare, args))).rows[0]).toEqual({ id });
    await asUser(db, TEST_USERS.carol, async () => {
      expect((await db.query(get, [otherOrg, id])).rows[0]).toEqual({ draft: null });
      await db.query(save, [otherOrg, 0, "1000", null, null, null]);
      await db.query(approve, [otherOrg, 1, true]);
      expect((await db.query(prepare, args.with(0, otherOrg).with(2, 1))).rows[0]).toEqual({ id: null });
      expect((await db.query(get, [otherOrg, id])).rows[0]).toEqual({ draft: null });
    });
  });
});
