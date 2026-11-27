import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createOrg, createTestDb, TEST_USERS } from "./helpers/db";

let db: PGlite;
let org: string;
let otherOrg: string;
let employee: string;
let otherEmployee: string;

const owner = <T>(callback: () => Promise<T>) => asUser(db, TEST_USERS.alice, callback);
const transition = (campaign: string, step: string) => owner(async () => (
  await db.query<{ ok: boolean }>("select public.transition_call_campaign($1, $2, $3) as ok", [org, campaign, step])
).rows[0]?.ok);

async function lead(phone: string, organization = org) {
  const { rows } = await db.query<{ id: string }>("select public.create_campaign_lead($1, $2, $3) as id", [organization, "Test contact", phone]);
  return rows[0]!.id;
}

async function consent(id: string, permission: "grant" | "withdraw", organization = org) {
  const { rows } = await db.query<{ updated_at: string }>("select updated_at::text from public.campaign_leads where id = $1", [id]);
  const reference = permission === "grant" ? "Consent form test reference" : null;
  return (await db.query<{ ok: boolean }>(
    "select public.update_campaign_lead($1, $2, $3, 'new', $4, $5) as ok",
    [organization, id, rows[0]!.updated_at, permission, reference],
  )).rows[0]?.ok;
}

async function create(campaign: string, ids: string[], selectedEmployee = employee) {
  return owner(async () => (await db.query<{ ok: boolean }>(
    "select public.create_call_campaign($1, $2, $3, $4, $5, $6) as ok",
    [org, campaign, selectedEmployee, "Product introduction", "Hello, may I explain our new product line?", ids],
  )).rows[0]?.ok);
}

describe("India campaign rehearsal database", () => {
  beforeAll(async () => {
    db = await createTestDb();
    org = await owner(() => createOrg(db, "Campaign workspace", "campaign-workspace"));
    otherOrg = await asUser(db, TEST_USERS.carol, () => createOrg(db, "Other workspace", "other-workspace"));
    const { rows } = await db.query<{ id: string }>(
      `insert into public.ai_employees (organization_id, name, role_title, persona, status, created_by)
       values ($1, 'Aria', 'Sales specialist', 'Speak in short phrases', 'active', $2),
              ($3, 'Other Aria', 'Sales specialist', 'Speak in short phrases', 'active', $4) returning id`,
      [org, TEST_USERS.alice, otherOrg, TEST_USERS.carol],
    );
    [employee, otherEmployee] = rows.map((row) => row.id) as [string, string];
    await db.query("insert into public.memberships (organization_id, user_id, role) values ($1, $2, 'member')", [org, TEST_USERS.bob]);
  }, 60_000);

  afterAll(async () => { await db?.close(); });

  it("isolates contact data and writes, validates Indian numbers, and deduplicates by workspace", async () => {
    await owner(() => lead("+919000000001"));
    await expect(owner(() => lead("+919000000001"))).rejects.toMatchObject({ code: "23505" });
    await expect(owner(() => lead("+12025550101"))).rejects.toMatchObject({ code: "23514" });
    await expect(owner(() => lead("+919000000001", otherOrg))).rejects.toMatchObject({ code: "42501" });
    await asUser(db, TEST_USERS.carol, () => lead("+919000000001", otherOrg));
    await expect(asUser(db, TEST_USERS.bob, () => lead("+919000000002"))).rejects.toMatchObject({ code: "42501" });
    const member = await asUser(db, TEST_USERS.bob, () => db.query("select id from public.campaign_leads"));
    expect(member.rows).toHaveLength(0);
    const manager = await owner(() => db.query("select id from public.campaign_leads"));
    expect(manager.rows).toHaveLength(1);
    await expect(owner(() => db.query("update public.campaign_leads set opted_out_at = null"))).rejects.toMatchObject({ code: "42501" });
  });

  it("requires approval, skips withdrawn and re-recorded consent, and saves a single outcome per lead", async () => {
    const campaign = randomUUID();
    const [first, second, third] = await owner(async () => [
      await lead("+919000000003"), await lead("+919000000004"), await lead("+919000000005"),
    ]);
    expect(await create(campaign, [first])).toBe(false);
    await owner(async () => {
      for (const id of [first, second, third]) expect(await consent(id, "grant")).toBe(true);
    });
    expect(await create(campaign, [first, first])).toBe(false);
    expect(await create(campaign, [first, second, third], otherEmployee)).toBe(false);
    expect(await create(campaign, [first, second, third])).toBe(true);
    expect(await create(campaign, [first, second, third])).toBe(true);
    expect(await transition(campaign, "rehearse")).toBe(false);
    expect(await transition(campaign, "approve")).toBe(true);
    await owner(async () => {
      expect(await consent(second, "withdraw")).toBe(true);
      expect(await consent(third, "grant")).toBe(true);
    });
    expect(await transition(campaign, "rehearse")).toBe(true);
    expect(await transition(campaign, "rehearse")).toBe(false);
    expect(await transition(campaign, "cancel")).toBe(false);
    const { rows } = await owner(() => db.query<{ lead_id: string; outcome: string }>(
      "select lead_id, outcome from public.call_campaign_recipients where campaign_id = $1", [campaign],
    ));
    expect(rows).toHaveLength(3);
    expect(Object.fromEntries(rows.map((row) => [row.lead_id, row.outcome]))).toEqual({
      [first]: "eligible", [second]: "skipped", [third]: "skipped",
    });
    const hidden = await asUser(db, TEST_USERS.carol, () => db.query("select id from public.call_campaigns where id = $1", [campaign]));
    expect(hidden.rows).toHaveLength(0);
    await expect(asUser(db, TEST_USERS.carol, () => db.query("select public.transition_call_campaign($1, $2, 'cancel')", [org, campaign]))).rejects.toMatchObject({ code: "42501" });
  });

  it("blocks stale lead edits, approval after opt-out, and rehearsal after cancel", async () => {
    const id = await owner(async () => {
      const id = await lead("+919000000006");
      expect(await consent(id, "grant")).toBe(true);
      return id;
    });
    const { rows: [previous] } = await db.query<{ stamp: string }>("select updated_at::text as stamp from public.campaign_leads where id = $1", [id]);
    const campaign = randomUUID();
    expect(await create(campaign, [id])).toBe(true);
    expect(await owner(() => consent(id, "withdraw"))).toBe(true);
    const stale = await owner(() => db.query<{ ok: boolean }>(
      "select public.update_campaign_lead($1, $2, $3, 'qualified', 'keep', null) as ok", [org, id, previous!.stamp],
    ));
    expect(stale.rows[0]?.ok).toBe(false);
    expect(await transition(campaign, "approve")).toBe(false);
    expect(await transition(campaign, "cancel")).toBe(true);
    expect(await transition(campaign, "rehearse")).toBe(false);
  });
});
