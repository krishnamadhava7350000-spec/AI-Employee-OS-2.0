import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createOrg, createTestDb, TEST_USERS } from "./helpers/db";

describe("employee configuration and retained history", () => {
  let db: PGlite;
  let org: string;
  let otherOrg: string;
  let first: string;
  let second: string;
  let other: string;

  const fields = {
    name: "Mira", role_title: "Support agent", persona: "Answers support questions.",
    tone: "Helpful", languages: ["en"], goals: [], knowledge_access: "selected",
    allowed_tools: [], greeting: "Hello", escalation_message: "Contact our team.",
    widget_enabled: false, allowed_origins: [],
  };
  const owner = <T>(fn: () => Promise<T>) => asUser(db, TEST_USERS.alice, fn);
  const save = async (docs: string[], employee: string | null = null, version: string | null = null, name = "Mira", settings: Record<string, unknown> = {}) => {
    const result = await db.query<{ id: string }>(
      "select public.save_employee_configuration($1,$2,$3,$4,$5) as id",
      [org, employee, version, JSON.stringify({ ...fields, name, ...settings }), docs],
    );
    return result.rows[0]!.id;
  };
  const snapshot = async (employee: string) => {
    const result = await db.query<{ name: string; version: string; docs: string[] }>(
      `select name, updated_at::text as version,
        array(select document_id from public.employee_knowledge_scopes where employee_id = e.id order by document_id) as docs
       from public.ai_employees e where id=$1`, [employee],
    );
    return result.rows[0]!;
  };

  beforeAll(async () => {
    db = await createTestDb();
    org = await owner(() => createOrg(db, "Studio one", "studio-one"));
    otherOrg = await asUser(db, TEST_USERS.carol, () => createOrg(db, "Studio two", "studio-two"));
    const document = async (organization: string, title: string) => (await db.query<{ id: string }>(
      "insert into public.knowledge_documents (organization_id,title,source_type,content) values ($1,$2,'text','Example studio opening hours.') returning id",
      [organization, title],
    )).rows[0]!.id;
    first = await owner(() => document(org, "Morning"));
    second = await owner(() => document(org, "Evening"));
    other = await asUser(db, TEST_USERS.carol, () => document(otherOrg, "Weekend"));
    await db.query("insert into public.memberships(organization_id,user_id,role) values ($1,$2,'member')", [org, TEST_USERS.bob]);
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("keeps the draft private and preserves new settings through older clients", async () => {
    await owner(async () => {
      const settings = { voice_profile: "calm", capture_fields: ["phone", "date"] };
      const id = await save([first], null, null, "Anika", { ...settings, status: "active" });
      const read = async () => (await db.query(
        "select status,voice_profile,capture_fields from public.ai_employees where id=$1", [id],
      )).rows[0];
      await save([second], id, (await snapshot(id)).version);
      expect(await read()).toEqual({ status: "draft", ...settings });
      for (const invalid of [{ voice_profile: "unknown" }, { capture_fields: ["phone", "phone"] }, { capture_fields: ["password"] }]) {
        await expect(save([], id, (await snapshot(id)).version, "Anika", invalid)).rejects.toMatchObject({ code: "23514" });
      }
      expect(await read()).toEqual({ status: "draft", ...settings });
      await save([second], id, (await snapshot(id)).version, "Anika", { voice_profile: "warm", capture_fields: [] });
      expect(await read()).toEqual({ status: "draft", voice_profile: "warm", capture_fields: [] });
    });
  });

  it("rolls back a rejected create and a rejected edit, including the previous selections", async () => {
    await owner(async () => {
      await expect(save([other], null, null, "Rejected")).rejects.toMatchObject({ code: "23503" });
      expect((await db.query("select id from public.ai_employees where name='Rejected'")).rows).toEqual([]);
      const id = await save([first]);
      const before = await snapshot(id);
      await expect(save([second, other], id, before.version, "Invalid edit")).rejects.toMatchObject({ code: "23503" });
      expect(await snapshot(id)).toEqual(before);
    });
  });

  it("applies one whole edit when two managers submit the same starting revision", async () => {
    await owner(async () => {
      const id = await save([first, first]);
      const revision = (await snapshot(id)).version;
      await save([second], id, revision, "Updated");
      await expect(save([first], id, revision, "Outdated")).rejects.toMatchObject({ code: "40001" });
      expect(await snapshot(id)).toMatchObject({ name: "Updated", docs: [second] });
    });
  });

  it("requires management rights in the requested workspace", async () => {
    for (const user of [TEST_USERS.bob, TEST_USERS.carol]) {
      await expect(asUser(db, user, () => save([first]))).rejects.toMatchObject({ code: "42501" });
    }
  });

  it.each(["web", "internal"])("retains the %s transcript and handoff after an attempted employee removal", async (channel) => {
    const id = await owner(() => save([first]));
    let session: string | null = null;
    if (channel === "web") {
      session = (await db.query<{ id: string }>(
        "insert into public.employee_sessions(organization_id,employee_id,token_hash) values($1,$2,repeat('a',64)) returning id",
        [org, id],
      )).rows[0]!.id;
    }
    const conversation = (await db.query<{ id: string }>(
      "insert into public.conversations(organization_id,employee_id,channel,session_id) values($1,$2,$3,$4) returning id",
      [org, id, channel, session],
    )).rows[0]!.id;
    await db.query("insert into public.messages(organization_id,conversation_id,role,content) values($1,$2,'user','Please contact me')", [org, conversation]);
    await db.query("insert into public.handoffs(organization_id,employee_id,conversation_id,reason,idempotency_key) values ($1,$2,$3,'Contact visitor',gen_random_uuid())", [org, id, conversation]);
    await owner(async () => {
      await db.query("update public.ai_employees set status='archived' where id=$1", [id]);
      await expect(db.query("delete from public.ai_employees where id=$1", [id])).rejects.toMatchObject({ code: "23503" });
      const result = await db.query(
        `select e.status, m.content, h.reason from public.ai_employees e
         join public.conversations c on c.employee_id=e.id join public.messages m on m.conversation_id=c.id
         join public.handoffs h on h.conversation_id=c.id where e.id=$1`, [id],
      );
      expect(result.rows).toEqual([{ status: "archived", content: "Please contact me", reason: "Contact visitor" }]);
    });
  });

  it("allows an empty archived employee to be removed", async () => {
    await owner(async () => {
      const id = await save([first]);
      expect((await db.query("delete from public.ai_employees where id=$1 returning id", [id])).rows).toEqual([]);
      await db.query("update public.ai_employees set status='archived' where id=$1", [id]);
      expect((await db.query("delete from public.ai_employees where id=$1 returning id", [id])).rows).toEqual([{ id }]);
    });
  });
});
