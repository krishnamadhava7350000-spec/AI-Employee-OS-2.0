import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { asUser, asService, createOrg, createTestDb, TEST_USERS } from "./helpers/db";

let db: PGlite, org: string, other: string, employee: string;
const owner = <T>(fn: () => Promise<T>) => asUser(db, TEST_USERS.alice, fn);
const profile = {
  name: "Anika",
  role_title: "Reception",
  tone: "Warm",
  persona: "Welcome the visitor.",
  greeting: "Hello from A",
  goals: [],
  languages: ["en"],
  escalation_message: "Ask our team.",
  capture_fields: ["date"],
  voice_profile: "calm",
};
const version = async () =>
  (
    await db.query<{ v: string }>("select updated_at::text as v from public.ai_employees where id=$1", [
      employee,
    ])
  ).rows[0]!.v;
const restore = (rev: number, stamp: string) =>
  db.query("select public.release_employee_profile($1,$2,$3,$4)", [org, employee, rev, stamp]);
const start = async (rev?: number) =>
  asService(
    db,
    async () =>
      (
        await db.query<{ id: string }>(
          "insert into public.conversations(organization_id,employee_id,channel,profile_revision) values ($1,$2,'internal',$3) returning id",
          [org, employee, rev ?? null],
        )
      ).rows[0]!.id,
  );

beforeAll(async () => {
  db = await createTestDb();
  org = await owner(() => createOrg(db, "Clinic", "revision-clinic"));
  other = await asUser(db, TEST_USERS.bob, () => createOrg(db, "Other", "revision-other"));
  employee = await owner(
    async () =>
      (
        await db.query<{ id: string }>(
          "select public.save_employee_configuration($1,null,null,$2,'{}') as id",
          [
            org,
            JSON.stringify({
              ...profile,
              knowledge_access: "none",
              allowed_tools: [],
              widget_enabled: false,
              allowed_origins: [],
            }),
          ],
        )
      ).rows[0]!.id,
  );
}, 120_000);
afterAll(async () => {
  await db?.close();
});

it("keeps A, trial B, released B and rollback A sessions stable while preserving current permissions", async () => {
  const a = await start();
  const stamp = await version();
  await owner(() =>
    db.query("select public.stage_employee_profile($1,$2,$3,$4)", [
      org,
      employee,
      stamp,
      JSON.stringify({
        ...profile,
        greeting: "Trial B",
        allowed_tools: ["bad"],
        knowledge_access: "all",
        widget_enabled: true,
      }),
    ]),
  );
  await owner(async () => {
    await expect(restore(2, stamp)).rejects.toMatchObject({ code: "23514" });
  });
  const trial = await start(2);
  const beforeRelease = await start();
  await asService(db, () =>
    db.query(
      "insert into public.messages(organization_id,conversation_id,role,content) values ($1,$2,'assistant','Fixture response')",
      [org, trial],
    ),
  );
  await owner(async () => {
    await restore(2, stamp);
    await expect(restore(1, stamp)).rejects.toMatchObject({ code: "40001" });
  });
  const b = await start();
  await owner(async () => {
    await restore(1, await version());
  });
  const rollback = await start();
  const ids = [a, trial, beforeRelease, b, rollback];
  const rows = await db.query<{ v: number; greeting: string }>(
    `select c.profile_revision as v,r.profile->>'greeting' as greeting
    from public.conversations c join public.employee_revisions r on (r.employee_id,r.organization_id,r.revision)=(c.employee_id,c.organization_id,c.profile_revision)
    where c.id=any($1) order by array_position($1::uuid[],c.id)`,
    [ids],
  );
  expect(rows.rows.map((r) => r.v)).toEqual([1, 2, 1, 3, 4]);
  expect(rows.rows.map((r) => r.greeting)).toEqual([
    "Hello from A",
    "Trial B",
    "Hello from A",
    "Trial B",
    "Hello from A",
  ]);
  expect(
    (
      await db.query(
        "select knowledge_access,allowed_tools,widget_enabled,status from public.ai_employees where id=$1",
        [employee],
      )
    ).rows[0],
  ).toEqual({ knowledge_access: "none", allowed_tools: [], widget_enabled: false, status: "draft" });
  await expect(
    db.query("update public.conversations set profile_revision=2 where id=$1", [a]),
  ).rejects.toMatchObject({ code: "23514" });
});

it("does not expose versions across tenants or permit editing history", async () => {
  await owner(async () => {
    await expect(
      db.query("delete from public.employee_revisions where employee_id=$1", [employee]),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(db.query("update public.employee_revisions set profile='{}'")).rejects.toMatchObject({
      code: "42501",
    });
  });
  await asUser(db, TEST_USERS.bob, async () => {
    expect(
      (await db.query("select * from public.employee_revisions where employee_id=$1", [employee])).rows,
    ).toEqual([]);
    await expect(restore(1, "2026-01-01")).rejects.toMatchObject({ code: "42501" });
    await expect(
      db.query("select public.release_employee_profile($1,$2,1,now())", [other, employee]),
    ).rejects.toThrow();
  });
});
