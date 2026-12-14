import { expect, it } from "vitest";
import { createTestDb, asUser, asService, TEST_USERS, createOrg } from "./helpers/db";

it("only permits scoped server writes for a current owner and rejects stale dispatches", async () => {
  const db = await createTestDb();
  try {
    const { alice, bob } = TEST_USERS;
    const org = await asUser(db, alice, () => createOrg(db, "Operations", "operations"));
    const other = await asUser(db, bob, () => createOrg(db, "Other team", "other-team"));
    const read = (tenant = org) =>
      db.query("select public.operations_read($1,$2) as result", [tenant, alice]);
    const save = (version = 0) =>
      db.query("select public.operations_commit($1,$2,$3,$4) as version", [
        org,
        alice,
        version,
        JSON.stringify({ schema: 1, credits: 10 }),
      ]);
    await expect(asUser(db, alice, () => save())).rejects.toMatchObject({ code: "42501" });
    await expect(asService(db, () => read(other))).rejects.toMatchObject({ code: "42501" });
    expect((await asService(db, () => save())).rows).toEqual([{ version: 1 }]);
    await expect(asService(db, () => save())).rejects.toMatchObject({ code: "40001" });
    expect((await asService(db, () => read())).rows[0]).toMatchObject({
      result: { revision: 1, state: { credits: 10 } },
    });
    await expect(asUser(db, alice, () => db.query("select * from operations_trials"))).rejects.toMatchObject({
      code: "42501",
    });
    await db.query("delete from memberships where organization_id=$1", [org]);
    await expect(asService(db, () => save(1))).rejects.toMatchObject({ code: "42501" });
  } finally {
    await db.close();
  }
});

it("keeps both read-only migration reports aligned with the migration files", async () => {
  const { readFile, readdir } = await import("node:fs/promises");
  const files = (await readdir("supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();
  const db = await createTestDb();
  try {
    const detailed = await db.query<{ version: string; migration: string; status: string }>(
      await readFile("supabase/verify-migrations.sql", "utf8"),
    );
    expect(detailed.rows.map((r) => r.version + "_" + r.migration + ".sql")).toEqual(files);
    expect(detailed.rows.filter((r) => r.status !== "ok")).toEqual([]);
    const checks = await db.query<{ migration: string; result: string }>(
      await readFile("docs/continuation/check-supabase.sql", "utf8"),
    );
    expect(checks.rows.map((r) => r.migration).sort()).toEqual(files);
    expect(checks.rows.filter((r) => r.result !== "PRESENT")).toEqual([]);
  } finally {
    await db.close();
  }
});
