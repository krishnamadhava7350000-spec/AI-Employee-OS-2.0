import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asUser,
  createOrg,
  createTestDb,
  TEST_USERS,
} from "./helpers/db";

let db: PGlite;
let acmeId: string;
let betaId: string;

describe("Phase 1 tenant isolation (Postgres + RLS)", () => {
  beforeAll(async () => {
    db = await createTestDb();
    acmeId = await asUser(db, TEST_USERS.alice, () =>
      createOrg(db, "Acme Studio", "acme-studio"),
    );
    betaId = await asUser(db, TEST_USERS.carol, () =>
      createOrg(db, "Beta Labs", "beta-labs"),
    );
  }, 60_000);

  afterAll(async () => {
    await db.close();
  });

  it("has RLS enabled on both tenant tables", async () => {
    const result = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity
       from pg_class
       where oid in ('public.organizations'::regclass, 'public.memberships'::regclass)
       order by relname`,
    );
    expect(result.rows).toHaveLength(2);
    expect(result.rows.every((row) => row.relrowsecurity)).toBe(true);
  });

  it("creates exactly one owner membership through the RPC", async () => {
    const org = await db.query<{ created_by: string }>(
      "select created_by from public.organizations where id = $1",
      [acmeId],
    );
    expect(org.rows[0]?.created_by).toBe(TEST_USERS.alice);

    const members = await db.query<{ user_id: string; role: string }>(
      "select user_id, role from public.memberships where organization_id = $1",
      [acmeId],
    );
    expect(members.rows).toEqual([
      { user_id: TEST_USERS.alice, role: "owner" },
    ]);
  });

  it("shows a member only their own organizations", async () => {
    const aliceOrgs = await asUser(db, TEST_USERS.alice, () =>
      db.query<{ id: string }>("select id from public.organizations"),
    );
    expect(aliceOrgs.rows.map((row) => row.id)).toEqual([acmeId]);

    const bobOrgs = await asUser(db, TEST_USERS.bob, () =>
      db.query("select id from public.organizations"),
    );
    expect(bobOrgs.rows).toHaveLength(0);

    const carolOrgs = await asUser(db, TEST_USERS.carol, () =>
      db.query<{ id: string }>("select id from public.organizations"),
    );
    expect(carolOrgs.rows.map((row) => row.id)).toEqual([betaId]);
  });

  it("denies cross-tenant reads of memberships", async () => {
    const result = await asUser(db, TEST_USERS.alice, () =>
      db.query(
        "select id from public.memberships where organization_id = $1",
        [betaId],
      ),
    );
    expect(result.rows).toHaveLength(0);
  });

  it("denies cross-tenant updates without erroring", async () => {
    const result = await asUser(db, TEST_USERS.alice, () =>
      db.query(
        "update public.organizations set name = 'Hijacked' where id = $1",
        [betaId],
      ),
    );
    expect(result.affectedRows).toBe(0);

    const stored = await db.query<{ name: string }>(
      "select name from public.organizations where id = $1",
      [betaId],
    );
    expect(stored.rows[0]?.name).toBe("Beta Labs");
  });

  it("lets an owner update their own organization name", async () => {
    const result = await asUser(db, TEST_USERS.alice, () =>
      db.query(
        "update public.organizations set name = 'Acme Studio HQ' where id = $1",
        [acmeId],
      ),
    );
    expect(result.affectedRows).toBe(1);
  });

  it("does not allow even an owner to rewrite the slug", async () => {
    await expect(
      asUser(db, TEST_USERS.alice, () =>
        db.query(
          "update public.organizations set slug = 'acme-renamed' where id = $1",
          [acmeId],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
  });

  it("blocks direct organization insertion by authenticated users", async () => {
    await expect(
      asUser(db, TEST_USERS.bob, () =>
        db.query(
          `insert into public.organizations (name, slug, created_by)
           values ('Sneaky', 'sneaky', $1)`,
          [TEST_USERS.bob],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
  });

  it("blocks direct membership insertion and privilege escalation", async () => {
    await expect(
      asUser(db, TEST_USERS.bob, () =>
        db.query(
          `insert into public.memberships (organization_id, user_id, role)
           values ($1, $2, 'owner')`,
          [acmeId, TEST_USERS.bob],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
  });

  it("returns no member directory to a non-member", async () => {
    const result = await asUser(db, TEST_USERS.alice, () =>
      db.query("select * from public.list_org_members($1)", [betaId]),
    );
    expect(result.rows).toHaveLength(0);
  });

  it("returns the directory to members only", async () => {
    const members = await asUser(db, TEST_USERS.alice, () =>
      db.query<{ user_id: string; email: string; role: string }>(
        "select * from public.list_org_members($1)",
        [acmeId],
      ),
    );
    expect(members.rows).toHaveLength(1);
    expect(members.rows[0]).toMatchObject({
      user_id: TEST_USERS.alice,
      email: "alice@example.com",
      role: "owner",
    });

    const bobView = await asUser(db, TEST_USERS.bob, () =>
      db.query("select * from public.list_org_members($1)", [acmeId]),
    );
    expect(bobView.rows).toHaveLength(0);
  });

  it("rejects unauthenticated RPC calls", async () => {
    await expect(
      asUser(db, null, () => createOrg(db, "Anon Org", "anon-org")),
    ).rejects.toThrow(/not authenticated/i);
  });

  it("enforces slug uniqueness at the database layer", async () => {
    await expect(
      asUser(db, TEST_USERS.carol, () =>
        createOrg(db, "Acme Clone", "acme-studio"),
      ),
    ).rejects.toThrow(/duplicate key/i);
  });

  it("rejects invalid organization names in the RPC", async () => {
    await expect(
      asUser(db, TEST_USERS.alice, () => createOrg(db, "A", "a")),
    ).rejects.toThrow(/invalid organization name/i);
  });
});
