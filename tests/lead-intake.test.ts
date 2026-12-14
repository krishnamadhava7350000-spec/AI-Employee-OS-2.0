import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { asService, asUser, createOrg, createTestDb, TEST_USERS } from "./helpers/db";
let db: PGlite, org: string, other: string, employee: string, second: string;
const key = "a".repeat(64),
  stranger = "b".repeat(64);
const manager = <T>(fn: () => Promise<T>) => asUser(db, TEST_USERS.alice, fn);
const configure = (orgId: string, id: string, hash: string | null) =>
  db.query("select public.set_intake_key($1,$2,$3)", [orgId, id, hash]);
const lead = (id: string, phone = "+919999999999") => ({
  event_id: id,
  source: "crm",
  name: "Test Customer",
  phone,
  course: "Design",
});
const request = async (event: object | null, id = employee, hash = key, reference?: string) =>
  (
    await db.query<{ result: { kind: string; reference: string; status: string } }>(
      "select public.intake_request($1,$2,$3,$4) as result",
      [id, hash, event ? JSON.stringify(event) : null, reference ?? null],
    )
  ).rows[0]!.result;
beforeAll(async () => {
  db = await createTestDb();
  const create = async (name: string, hash: string) => {
    const id = await createOrg(db, name, name);
    const result = (
      await db.query<{ id: string }>(
        "insert into public.ai_employees(organization_id,name,role_title,persona) values ($1,'Mira','Advisor','Help with applications') returning id",
        [id],
      )
    ).rows[0]!.id;
    await configure(id, result, hash);
    return [id, result] as const;
  };
  [org, employee] = await manager(() => create("studio", key));
  [other, second] = await asUser(db, TEST_USERS.bob, () => create("other", stranger));
}, 120_000);
afterAll(async () => {
  await db?.close();
});

it("scopes intake and status to one employee and turns repeated CRM events into one review task", async () => {
  await manager(async () => {
    await expect(configure(other, second, key)).rejects.toMatchObject({ code: "42501" });
    await expect(request(lead("example"))).rejects.toMatchObject({ code: "42501" });
    await expect(db.query("select * from public.intake_keys")).rejects.toMatchObject({ code: "42501" });
  });
  const ref = await asService(db, async () => {
    expect((await request(lead("example"), employee, stranger)).kind).toBe("denied");
    const first = await request(lead("event-1"));
    expect(first).toMatchObject({ kind: "accepted", status: "pending" });
    expect(await request(lead("event-1"))).toMatchObject({ kind: "duplicate", reference: first.reference });
    expect(await request(lead("event-2"))).toMatchObject({ kind: "duplicate", reference: first.reference });
    expect((await request(lead("event-1", "+918888888888"))).kind).toBe("conflict");
    expect(await request(null, employee, key, first.reference)).toEqual({ ...first, kind: "status" });
    expect((await request(null, second, stranger, first.reference)).kind).toBe("missing");
    return first.reference;
  });
  expect(
    (await db.query("select status,course from public.intake_tasks where organization_id=$1", [org])).rows,
  ).toEqual([{ status: "pending", course: "Design" }]);
  expect(
    (await db.query("select consent_at from public.campaign_leads where organization_id=$1", [org])).rows,
  ).toEqual([{ consent_at: null }]);
  await asUser(db, TEST_USERS.bob, async () => {
    expect((await db.query("select id from public.intake_tasks")).rows).toEqual([]);
    await expect(db.query("select public.finish_intake_task($1,$2)", [org, ref])).rejects.toMatchObject({
      code: "42501",
    });
  });
  await manager(async () => {
    await db.query("select public.finish_intake_task($1,$2)", [org, ref]);
    await expect(db.query("select public.finish_intake_task($1,$2)", [org, ref])).rejects.toMatchObject({
      code: "40001",
    });
  });
  await asService(db, async () => expect((await request(null, employee, key, ref)).status).toBe("reviewed"));
});

it("deduplicates within five minutes, cancels outstanding reviews on withdrawal, and rejects revoked keys", async () => {
  await db.query(
    "update public.intake_tasks set created_at=now()-interval '301 seconds' where organization_id=$1",
    [org],
  );
  const item = await asService(db, () => request(lead("later")));
  expect(item.kind).toBe("accepted");
  await db.query("update public.campaign_leads set opted_out_at=now() where organization_id=$1", [org]);
  await asService(db, async () => {
    expect((await request(null, employee, key, item.reference)).status).toBe("cancelled");
    expect((await request(lead("withdrawn"))).kind).toBe("suppressed");
  });
  await manager(() => configure(org, employee, null));
  await asService(db, async () =>
    expect((await request(null, employee, key, item.reference)).kind).toBe("denied"),
  );
});

it("honors 120 requests in a rolling minute and 1000 daily tasks at each endpoint", async () => {
  await db.query("delete from public.intake_requests where organization_id=$1", [other]);
  await asService(db, async () => {
    for (let i = 1; i <= 120; i++)
      expect((await request(lead("other-" + i), second, stranger)).kind).toBe(
        i === 1 ? "accepted" : "duplicate",
      );
    expect((await request(lead("other-121"), second, stranger)).kind).toBe("rate");
  });
  await db.query(
    "update public.intake_requests set requested_at=now()-interval '61 seconds' where organization_id=$1",
    [other],
  );
  await db.query(
    `insert into public.intake_tasks(organization_id,employee_id,lead_id,source)
    select organization_id,$1,id,'form' from public.campaign_leads cross join generate_series(1,998)n where organization_id=$2`,
    [second, other],
  );
  await asService(db, async () => {
    expect((await request(lead("thousand", "+919777777777"), second, stranger)).kind).toBe("accepted");
    expect((await request(lead("limit", "+919666666666"), second, stranger)).kind).toBe("daily");
    expect((await request(lead("thousand", "+919777777777"), second, stranger)).kind).toBe("duplicate");
  });
});
