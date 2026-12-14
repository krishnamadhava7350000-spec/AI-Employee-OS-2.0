import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, it, expect } from "vitest";
import { asUser, createOrg, createTestDb, TEST_USERS } from "./helpers/db";

let db: PGlite, org: string, employee: string;
const owner = <T>(fn: () => Promise<T>) => asUser(db, TEST_USERS.alice, fn);
const add = async (values: string[]) =>
  (await db.query<{ id: string }>("select public.propose_facts($1,$2) as id", [org, values])).rows.map(
    (x) => x.id,
  );
const decide = (id: string, approve: boolean) =>
  db.query("select public.review_fact($1,$2,$3)", [org, id, approve]);
const search = () =>
  db.query(
    "select content from public.match_employee_knowledge($1,null,null,'Where is the Larkspur locker?',6)",
    [employee],
  );
beforeAll(async () => {
  db = await createTestDb();
  org = await owner(() => createOrg(db, "School", "fact-school"));
  employee = await owner(
    async () =>
      (
        await db.query<{ id: string }>(
          "insert into public.ai_employees (organization_id,name,role_title,persona) values ($1,'Ria','Tutor','Teach approved material') returning id",
          [org],
        )
      ).rows[0]!.id,
  );
}, 120_000);
afterAll(async () => {
  await db?.close();
});

it("never retrieves pending, rejected, withdrawn, cross-tenant or out-of-scope facts", async () => {
  const [id, bad] = await owner(() =>
    add(["Larkspur locker is upstairs.", "Larkspur locker is downstairs."]),
  );
  await asUser(db, TEST_USERS.bob, async () => {
    await expect(add(["Wrong workspace"])).rejects.toMatchObject({ code: "42501" });
    await expect(decide(id!, true)).rejects.toMatchObject({ code: "42501" });
    expect((await db.query("select * from public.reviewed_facts")).rows).toEqual([]);
    expect((await search()).rows).toEqual([]);
  });
  await owner(async () => {
    expect((await search()).rows).toEqual([]);
    await decide(bad!, false);
    await expect(decide(bad!, true)).rejects.toMatchObject({ code: "40001" });
    await decide(id!, true);
    expect((await search()).rows).toEqual([{ content: "Larkspur locker is upstairs." }]);
    for (const mode of ["none", "selected", "all"]) {
      await db.query("update public.ai_employees set knowledge_access=$1 where id=$2", [mode, employee]);
      expect((await search()).rows.length).toBe(mode === "all" ? 1 : 0);
    }
    await decide(id!, false);
    expect((await search()).rows).toEqual([]);
  });
  await asUser(db, TEST_USERS.bob, async () => expect((await search()).rows).toEqual([]));
});

it("limits each fact to 1000 code points, the collection to 500 active items and 30000 characters", async () => {
  await owner(async () => {
    const reject = async (v: string[]) => expect(add(v)).rejects.toMatchObject({ code: "23514" });
    await reject(["a".repeat(1001)]);
    const one = await add(["a".repeat(999), "b".repeat(1000)]);
    for (const id of one) await decide(id, false);
    await add(Array.from({ length: 499 }, (_, i) => ("Reference " + i).padEnd(60, "x")));
    await reject(["a".repeat(61)]);
    const [last] = await add(["a".repeat(59)]);
    await reject(["x"]);
    await decide(last!, false);
    const [rare] = await add(["Larkspur locker is on floor seven.".padEnd(60, "!")]);
    await decide(rare!, true);
    expect((await search()).rows).toEqual([
      { content: "Larkspur locker is on floor seven.".padEnd(60, "!") },
    ]);
    expect(
      (
        await db.query(
          "select count(*)::int as n,sum(length(content))::int as chars from public.reviewed_facts where status<>'rejected'",
        )
      ).rows,
    ).toEqual([{ n: 500, chars: 30000 }]);
    await reject(["x"]);
  });
});

it.each(["image", "voice", "website"])(
  "stages %s facts with provenance and retrieves only the accepted item",
  async (kind) => {
    const phrase = kind + "alphadome";
    const lib = await owner(() => createOrg(db, "Study " + kind, "study-" + kind));
    const emp = (
      await db.query<{ id: string }>(
        "insert into ai_employees(organization_id,name,role_title,persona,knowledge_access) values ($1,'Teacher','Guide','Answer from the study','all') returning id",
        [lib],
      )
    ).rows[0]!.id;
    const ask = () =>
      db.query<{ content: string }>(
        "select content from public.match_employee_knowledge($1,null,null,$2,6)",
        [emp, phrase],
      );
    const saved = () =>
      db.query("select propose_source_facts($1,$2,$3,$4)", [
        lib,
        [phrase + " accepted", phrase + " rejected"],
        kind,
        "a".repeat(64),
      ]);
    await expect(asUser(db, TEST_USERS.bob, saved)).rejects.toMatchObject({ code: "42501" });
    await owner(saved);
    const facts = await owner(() =>
      db.query<{ id: string; content: string; source_kind: string }>(
        "select id,content,source_kind from reviewed_facts where organization_id=$1",
        [lib],
      ),
    );
    expect(facts.rows.map((r) => r.source_kind)).toEqual([kind, kind]);
    expect((await owner(ask)).rows).toEqual([]);
    for (const item of facts.rows)
      await owner(() =>
        db.query("select review_fact($1,$2,$3)", [lib, item.id, item.content.endsWith("accepted")]),
      );
    expect((await owner(ask)).rows).toEqual([{ content: phrase + " accepted" }]);
  },
);
