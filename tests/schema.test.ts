import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asService,
  asUser,
  createOrg,
  createTestDb,
  TEST_USERS,
} from "./helpers/db";

let db: PGlite;
let acmeId: string;
let employeeId: string;
let employeePublicId: string;
let otherDocId: string;

const EMBEDDING_MODEL = "test-embed";
const vector = (axis: number): string =>
  JSON.stringify(Array.from({ length: 1536 }, (_, index) => (index === axis ? 1 : 0)));

async function addMember(userId: string, role: "admin" | "member") {
  await db.query(
    "insert into public.memberships (organization_id, user_id, role) values ($1, $2, $3)",
    [acmeId, userId, role],
  );
}

async function createEmployee(
  organizationId: string,
  name = "Ava",
  status = "active",
) {
  const result = await db.query<{ id: string; public_id: string }>(
    `insert into public.ai_employees
       (organization_id, name, role_title, persona, status)
     values ($1, $2, 'Front desk assistant', 'Warm, accurate and concise.', $3)
     returning id, public_id`,
    [organizationId, name, status],
  );
  return result.rows[0]!;
}

async function createDocument(
  organizationId: string,
  title: string,
  content: string,
  axis = 0,
) {
  const result = await db.query<{ id: string }>(
    `insert into public.knowledge_documents
       (organization_id, title, source_type, content)
     values ($1, $2, 'text', $3)
     returning id`,
    [organizationId, title, content],
  );
  const id = result.rows[0]!.id;

  await db.query(
    `insert into public.knowledge_chunks
       (organization_id, document_id, chunk_index, content, token_count, embedding, embedding_model)
     values ($1, $2, 0, $3, 12, $4::vector, $5)`,
    [organizationId, id, content, vector(axis), EMBEDDING_MODEL],
  );

  await db.query(
    `update public.knowledge_documents
     set status = 'ready', chunk_count = 1, embedding_model = $2
     where id = $1`,
    [id, EMBEDDING_MODEL],
  );

  return id;
}

it("ships the same ordered migrations in the fresh-install SQL bundle", () => {
  execFileSync(process.execPath, ["scripts/generate-supabase-bundle.mjs", "--check"]);
});

describe("Phase 2-6 schema and security", () => {
  beforeAll(async () => {
    db = await createTestDb();

    acmeId = await asUser(db, TEST_USERS.alice, () =>
      createOrg(db, "Acme Studio", "acme-studio"),
    );
    await asUser(db, TEST_USERS.carol, () =>
      createOrg(db, "Beta Labs", "beta-labs"),
    );

    await addMember(TEST_USERS.bob, "member");

    const employee = await asUser(db, TEST_USERS.alice, () =>
      createEmployee(acmeId),
    );
    employeeId = employee.id;
    employeePublicId = employee.public_id;

    await asUser(db, TEST_USERS.alice, () =>
      createDocument(
        acmeId,
        "Refund policy",
        "Refunds are available within 30 days of purchase with a receipt.",
      ),
    );
    otherDocId = await asUser(db, TEST_USERS.alice, () =>
      createDocument(
        acmeId,
        "Opening hours",
        "The studio is open Monday to Friday from 9am to 5pm.",
        1,
      ),
    );
  }, 120_000);

  afterAll(async () => {
    await db.close();
  });

  it("allows only the server service role to check launch schema readiness", async () => {
    const probe = "select public.launch_readiness_progress() as ready";
    await expect(asUser(db, TEST_USERS.alice, () => db.query(probe)))
      .rejects.toMatchObject({ code: "42501" });
    const result = await asService(db, () => db.query(probe));
    expect(result.rows).toEqual([{ ready: true }]);
  });

  it.each([
    "alter table public.handoffs disable trigger handoffs_record_verified_effect",
    "alter table public.brain_actions disable trigger count_chat_confirmation",
  ])("reports incomplete recovery capabilities after %s", async (disable) => {
    await db.exec("begin");
    try {
      await db.exec(disable);
      const check = await asService(db, () => db.query("select public.launch_readiness_progress() as ready"));
      expect(check.rows).toEqual([{ ready: false }]);
    } finally {
      await db.exec("rollback");
    }
  });

  it("retrieves a rare fact among 500 items totaling 30,000 characters", async () => {
    await db.exec("begin");
    try {
      const fixture = await db.query(`
        with docs as (
          insert into public.knowledge_documents
            (organization_id,title,source_type,content,status,chunk_count,embedding_model,created_by)
          select $1, 'Guide ' || n, 'text',
            rpad(case when n = 500 then 'Larkspur locker number is 749.' else 'Badge ' || n end,
                 case n when 1 then 1000 when 500 then 116 else 58 end, ' notes'),
            'ready', 1, $2, $4
          from generate_series(1,500) n returning id,content
        ), chunks as (
          insert into public.knowledge_chunks
            (organization_id,document_id,chunk_index,content,token_count,embedding,embedding_model)
          select $1,id,0,content,12,$3::vector,$2 from docs returning content
        )
        select count(*)::int as items, max(length(content)) as longest,
               sum(length(content))::int as total from chunks`, [acmeId, EMBEDDING_MODEL, vector(0), TEST_USERS.alice]);
      expect(fixture.rows).toEqual([{ items: 500, longest: 1000, total: 30000 }]);
      const matches = await asService(db, () => db.query(
        "select document_title,content from public.match_public_employee_knowledge($1,null,null,'Larkspur locker',6)",
        [employeePublicId],
      ));
      expect(matches.rows).toEqual([{ document_title: "Guide 500", content: expect.stringContaining("749") }]);
    } finally {
      await db.exec("rollback");
    }
  });

  // A customer question carries filler words. Matching every word of it once
  // dropped useful documents, so ranking must accept any word of the question.
  it("matches a document when the question wraps the fact in extra words", async () => {
    await db.exec("begin");
    try {
      await db.query(`
        with doc as (
          insert into public.knowledge_documents
            (organization_id,title,source_type,content,status,chunk_count,embedding_model,created_by)
          values ($1,'Rates','text','car price is 200 rupees','ready',1,$2,$4) returning id,content
        ), chunk as (
          insert into public.knowledge_chunks
            (organization_id,document_id,chunk_index,content,token_count,embedding,embedding_model)
          select $1,id,0,content,5,$3::vector,$2 from doc returning content
        )
        select count(*)::int as items from chunk`, [acmeId, EMBEDDING_MODEL, vector(0), TEST_USERS.alice]);
      const matches = await asService(db, () => db.query(
        "select document_title from public.match_public_employee_knowledge($1,null,null,'What is the car price?',6)",
        [employeePublicId],
      ));
      expect(matches.rows).toEqual([{ document_title: "Rates" }]);
    } finally {
      await db.exec("rollback");
    }
  });

  it("reserves each chat turn once and enforces the cap in the database", async () => {
    await asService(db, async () => {
      const session = await db.query<{id: string}>(
        "insert into public.employee_sessions(organization_id,employee_id,token_hash) values ($1,$2,$3) returning id",
        [acmeId, employeeId, "7".repeat(64)],
      );
      const id = session.rows[0]!.id;
      const reserve = async (turn: string) => {
        const response = await db.query<{outcome: string}>(
          "select public.reserve_chat_turn($1,$2,$3,$4,2) as outcome",
          [id, acmeId, employeeId, turn],
        );
        return response.rows[0]!.outcome;
      };
      const first = randomUUID();
      expect(await reserve(first)).toBe("reserved");
      expect(await reserve(first)).toBe("duplicate");
      expect(await reserve(randomUUID())).toBe("reserved");
      expect(await reserve(randomUUID())).toBe("limit");
      expect((await db.query("select message_count from employee_sessions where id=$1", [id])).rows)
        .toEqual([{ message_count: 2 }]);
    });
  });

  it("lets an owner create an employee with a distinct public id", async () => {
    expect(employeeId).toBeTruthy();
    expect(employeePublicId).toBeTruthy();
    expect(employeePublicId).not.toBe(employeeId);

    const row = await db.query<{ created_by: string; status: string }>(
      "select created_by, status from public.ai_employees where id = $1",
      [employeeId],
    );
    expect(row.rows[0]).toMatchObject({
      created_by: TEST_USERS.alice,
      status: "active",
    });
  });

  it("shows employees only to organization members", async () => {
    const memberView = await asUser(db, TEST_USERS.bob, () =>
      db.query("select id from public.ai_employees where id = $1", [employeeId]),
    );
    expect(memberView.rows).toHaveLength(1);

    const outsiderView = await asUser(db, TEST_USERS.carol, () =>
      db.query("select id from public.ai_employees where id = $1", [employeeId]),
    );
    expect(outsiderView.rows).toHaveLength(0);
  });

  it("denies employee creation to members and non-members", async () => {
    await expect(
      asUser(db, TEST_USERS.bob, () => createEmployee(acmeId, "Sneaky")),
    ).rejects.toThrow(/row-level security|permission denied/i);

    await expect(
      asUser(db, TEST_USERS.carol, () => createEmployee(acmeId, "Sneaky")),
    ).rejects.toThrow(/row-level security|permission denied/i);
  });

  it("prevents a member from changing an employee", async () => {
    const result = await asUser(db, TEST_USERS.bob, () =>
      db.query(
        "update public.ai_employees set name = 'Hijacked' where id = $1",
        [employeeId],
      ),
    );
    expect(result.affectedRows).toBe(0);
  });

  it("prevents editing an archived employee", async () => {
    const draft = await asUser(db, TEST_USERS.alice, () =>
      createEmployee(acmeId, "Retired", "draft"),
    );

    await asUser(db, TEST_USERS.alice, () =>
      db.query(
        "update public.ai_employees set status = 'archived' where id = $1",
        [draft.id],
      ),
    );

    await expect(
      asUser(db, TEST_USERS.alice, () =>
        db.query(
          "update public.ai_employees set name = 'Renamed' where id = $1",
          [draft.id],
        ),
      ),
    ).rejects.toThrow(/archived employees cannot be modified/i);
  });

  it("retrieves ready knowledge with hybrid ranking", async () => {
    const result = await asUser(db, TEST_USERS.alice, () =>
      db.query<{ document_title: string; similarity: number }>(
        `select * from public.match_employee_knowledge($1, $2::vector, $3, $4, 6)`,
        [employeeId, vector(0), EMBEDDING_MODEL, "refund policy"],
      ),
    );
    expect(result.rows[0]?.document_title).toBe("Refund policy");
    expect(result.rows[0]?.similarity).toBeGreaterThan(0);
  });

  it("returns keyword matches when no embedding is supplied", async () => {
    const result = await asUser(db, TEST_USERS.alice, () =>
      db.query<{ document_title: string }>(
        `select * from public.match_employee_knowledge($1, null, null, $2, 6)`,
        [employeeId, "opening hours"],
      ),
    );
    expect(result.rows.map((row) => row.document_title)).toContain(
      "Opening hours",
    );
  });

  it("rejects unrelated keywords and incompatible vectors on all retrieval paths", async () => {
    const query = (name: string, id: string) => db.query(
      `select * from public.${name}($1, $2::vector, $3, $4, 6)`,
      [id, vector(0), "retired-model", "quasar"],
    );
    const privateRows = await asUser(db, TEST_USERS.alice, () => query("match_employee_knowledge", employeeId));
    expect(privateRows.rows).toEqual([]);
    await asService(db, async () => {
      expect((await query("match_public_employee_knowledge", employeePublicId)).rows).toEqual([]);
      expect((await query("match_employee_knowledge_service", employeeId)).rows).toEqual([]);
    });
  });

  it("honours selected and none knowledge access", async () => {
    await asUser(db, TEST_USERS.alice, async () => {
      await db.query(
        `insert into public.employee_knowledge_scopes
           (employee_id, document_id, organization_id)
         values ($1, $2, $3)`,
        [employeeId, otherDocId, acmeId],
      );
      await db.query(
        "update public.ai_employees set knowledge_access = 'selected' where id = $1",
        [employeeId],
      );
    });

    // An exact vector match for the unselected document must not leak through,
    // and the selected document is orthogonal to this query.
    const unrelated = await asUser(db, TEST_USERS.alice, () =>
      db.query("select * from public.match_employee_knowledge($1, $2::vector, $3, '', 6)",
        [employeeId, vector(0), EMBEDDING_MODEL]),
    );
    expect(unrelated.rows).toHaveLength(0);

    const selected = await asUser(db, TEST_USERS.alice, () =>
      db.query<{ document_title: string }>(
        `select * from public.match_employee_knowledge($1, $2::vector, $3, $4, 6)`,
        [employeeId, vector(1), EMBEDDING_MODEL, ""],
      ),
    );
    expect(selected.rows.map((row) => row.document_title)).toEqual([
      "Opening hours",
    ]);

    await asUser(db, TEST_USERS.alice, () =>
      db.query(
        "update public.ai_employees set knowledge_access = 'none' where id = $1",
        [employeeId],
      ),
    );

    const none = await asUser(db, TEST_USERS.alice, () =>
      db.query(
        `select * from public.match_employee_knowledge($1, $2::vector, $3, $4, 6)`,
        [employeeId, vector(0), EMBEDDING_MODEL, "refund"],
      ),
    );
    expect(none.rows).toHaveLength(0);

    await asUser(db, TEST_USERS.alice, () =>
      db.query(
        "update public.ai_employees set knowledge_access = 'all' where id = $1",
        [employeeId],
      ),
    );
  });

  it("denies cross-tenant knowledge retrieval", async () => {
    const result = await asUser(db, TEST_USERS.carol, () =>
      db.query(
        `select * from public.match_employee_knowledge($1, $2::vector, $3, $4, 6)`,
        [employeeId, vector(0), EMBEDDING_MODEL, "refund"],
      ),
    );
    expect(result.rows).toHaveLength(0);
  });

  it("lets only the service role read public knowledge for an active employee", async () => {
    const publicRows = await asService(db, () =>
      db.query<{ document_title: string }>(
        `select * from public.match_public_employee_knowledge($1, $2::vector, $3, $4, 6)`,
        [employeePublicId, vector(0), EMBEDDING_MODEL, "refund"],
      ),
    );
    expect(publicRows.rows[0]?.document_title).toBe("Refund policy");
    expect(publicRows.rows.length).toBeGreaterThan(0);

    await asUser(db, TEST_USERS.alice, () =>
      db.query(
        "update public.ai_employees set status = 'paused' where id = $1",
        [employeeId],
      ),
    );
    const pausedRows = await asService(db, () =>
      db.query(
        `select * from public.match_public_employee_knowledge($1, $2::vector, $3, $4, 6)`,
        [employeePublicId, vector(0), EMBEDDING_MODEL, "refund"],
      ),
    );
    expect(pausedRows.rows).toHaveLength(0);

    await asUser(db, TEST_USERS.alice, () =>
      db.query(
        "update public.ai_employees set status = 'active' where id = $1",
        [employeeId],
      ),
    );
  });

  it("keeps conversations and messages tenant-scoped", async () => {
    const session = await asService(db, () =>
      db.query<{ id: string }>(
        `insert into public.employee_sessions
           (organization_id, employee_id, token_hash)
         values ($1, $2, $3) returning id`,
        [acmeId, employeeId, "a".repeat(64)],
      ),
    );
    const sessionId = session.rows[0]!.id;

    const conversation = await asService(db, () =>
      db.query<{ id: string }>(
        `insert into public.conversations
           (organization_id, employee_id, session_id, channel)
         values ($1, $2, $3, 'web') returning id`,
        [acmeId, employeeId, sessionId],
      ),
    );
    const conversationId = conversation.rows[0]!.id;

    await asService(db, () =>
      db.query(
        `insert into public.messages
           (organization_id, conversation_id, role, content)
         values ($1, $2, 'user', 'Do you refund?')`,
        [acmeId, conversationId],
      ),
    );

    const memberRows = await asUser(db, TEST_USERS.bob, () =>
      db.query("select id from public.messages where conversation_id = $1", [
        conversationId,
      ]),
    );
    expect(memberRows.rows).toHaveLength(1);

    const outsiderRows = await asUser(db, TEST_USERS.carol, () =>
      db.query("select id from public.messages where conversation_id = $1", [
        conversationId,
      ]),
    );
    expect(outsiderRows.rows).toHaveLength(0);

    // Public sessions are invisible to browser clients.
    await expect(
      asUser(db, TEST_USERS.alice, () =>
        db.query("select id from public.employee_sessions"),
      ),
    ).rejects.toThrow(/permission denied/i);
  });

  it("enforces RFC-BRAIN-001 action guards and single-use confirmation", async () => {
    const fixture = await asService(db, async () => {
      const session = await db.query<{ id: string }>(
        `insert into public.employee_sessions
           (organization_id, employee_id, token_hash)
         values ($1, $2, $3) returning id`,
        [acmeId, employeeId, "b".repeat(64)],
      );
      const conversation = await db.query<{ id: string }>(
        `insert into public.conversations
           (organization_id, employee_id, session_id, channel)
         values ($1, $2, $3, 'web') returning id`,
        [acmeId, employeeId, session.rows[0]!.id],
      );
      return { conversationId: conversation.rows[0]!.id };
    });

    const tokenHash = "c".repeat(64);
    const action = await asService(db, () =>
      db.query<{ id: string }>(
        `insert into public.brain_actions
           (organization_id, employee_id, conversation_id, tool_name,
            arguments, status, confirmation_token_hash, confirmation_expires_at)
         values ($1, $2, $3, 'request_human_handoff', '{"reason":"Customer asked"}',
                 'proposed', $4, now() + interval '10 minutes')
         returning id`,
        [acmeId, employeeId, fixture.conversationId, tokenHash],
      ),
    );
    const actionId = action.rows[0]!.id;

    const first = await asService(db, () =>
      db.query<{ status: string; fencing_token: number }>(
        "select * from public.confirm_and_claim_brain_action($1, $2, $3, 30)",
        [actionId, tokenHash, TEST_USERS.alice],
      ),
    );
    expect(first.rows[0]).toMatchObject({
      status: "executing",
      fencing_token: 1,
    });

    const second = await asService(db, () =>
      db.query(
        "select * from public.confirm_and_claim_brain_action($1, $2, $3, 30)",
        [actionId, tokenHash, TEST_USERS.alice],
      ),
    );
    expect(second.rows).toHaveLength(0);

    const wrongFence = await asService(db, () =>
      db.query("select public.complete_brain_action($1, $2, $3, $4::jsonb)", [
        actionId,
        TEST_USERS.alice,
        99,
        JSON.stringify({ verified: true }),
      ]),
    );
    expect(wrongFence.rows[0]).toMatchObject({ complete_brain_action: false });

    const completed = await asService(db, () =>
      db.query("select public.complete_brain_action($1, $2, $3, $4::jsonb)", [
        actionId,
        TEST_USERS.alice,
        1,
        JSON.stringify({ verified: true }),
      ]),
    );
    expect(completed.rows[0]).toMatchObject({ complete_brain_action: true });

    // Service role has no direct UPDATE grant; the trigger is exercised at
    // owner level as the second, database-level guard.
    await expect(
      db.query(
        "update public.brain_actions set status = 'failed' where id = $1",
        [actionId],
      ),
    ).rejects.toThrow(/invalid brain action transition/i);

    await expect(
      asService(db, () =>
        db.query(
          `insert into public.brain_actions
             (organization_id, employee_id, conversation_id, tool_name, arguments, status)
           values ($1, $2, $3, 'request_human_handoff', '{}', 'proposed')`,
          [acmeId, employeeId, fixture.conversationId],
        ),
      ),
    ).rejects.toThrow(/proposed_has_token/i);
  });

  it("keeps audit events append-only and manager-visible", async () => {
    await asService(db, () =>
      db.query(
        `insert into public.audit_events
           (organization_id, actor_type, action, target_type, metadata)
         values ($1, 'system', 'test.event', 'employee', '{"safe":true}')`,
        [acmeId],
      ),
    );

    const ownerView = await asUser(db, TEST_USERS.alice, () =>
      db.query("select id from public.audit_events where organization_id = $1", [
        acmeId,
      ]),
    );
    expect(ownerView.rows.length).toBeGreaterThan(0);

    const memberView = await asUser(db, TEST_USERS.bob, () =>
      db.query("select id from public.audit_events where organization_id = $1", [
        acmeId,
      ]),
    );
    expect(memberView.rows).toHaveLength(0);

    // The service role has no UPDATE grant; the trigger is the second guard
    // and is exercised here at owner level.
    await expect(
      db.query("update public.audit_events set action = 'tampered'"),
    ).rejects.toThrow(/append-only/i);
  });

  it("consumes rate limits atomically and resets after the window", async () => {
    const bucket = "test:bucket";
    const first = await asService(db, () =>
      db.query<{ consume_rate_limit: boolean }>(
        "select public.consume_rate_limit($1, 2, 60)",
        [bucket],
      ),
    );
    const second = await asService(db, () =>
      db.query<{ consume_rate_limit: boolean }>(
        "select public.consume_rate_limit($1, 2, 60)",
        [bucket],
      ),
    );
    const third = await asService(db, () =>
      db.query<{ consume_rate_limit: boolean }>(
        "select public.consume_rate_limit($1, 2, 60)",
        [bucket],
      ),
    );

    expect([
      first.rows[0]?.consume_rate_limit,
      second.rows[0]?.consume_rate_limit,
      third.rows[0]?.consume_rate_limit,
    ]).toEqual([true, true, false]);

    await db.query(
      "update public.rate_limit_windows set window_started_at = now() - interval '2 minutes' where bucket = $1",
      [bucket],
    );

    const afterWindow = await asService(db, () =>
      db.query<{ consume_rate_limit: boolean }>(
        "select public.consume_rate_limit($1, 2, 60)",
        [bucket],
      ),
    );
    expect(afterWindow.rows[0]?.consume_rate_limit).toBe(true);
  });

  it("deduplicates handoffs and permits only tenant managers to triage them", async () => {
    const fixture = await asService(db, async () => {
      const session = await db.query<{ id: string }>(
        `insert into public.employee_sessions
           (organization_id, employee_id, token_hash)
         values ($1, $2, $3) returning id`,
        [acmeId, employeeId, "d".repeat(64)],
      );
      const conversation = await db.query<{ id: string }>(
        `insert into public.conversations
           (organization_id, employee_id, session_id, channel)
         values ($1, $2, $3, 'web') returning id`,
        [acmeId, employeeId, session.rows[0]!.id],
      );
      return conversation.rows[0]!.id;
    });

    const key = "00000000-0000-4000-8000-000000000001";
    await asService(db, () =>
      db.query(
        `insert into public.handoffs
           (organization_id, employee_id, conversation_id, reason, idempotency_key)
         values ($1, $2, $3, 'Customer requested a person', $4)`,
        [acmeId, employeeId, fixture, key],
      ),
    );

    await expect(
      asService(db, () =>
        db.query(
          `insert into public.handoffs
             (organization_id, employee_id, conversation_id, reason, idempotency_key)
           values ($1, $2, $3, 'Customer requested a person', $4)`,
          [acmeId, employeeId, fixture, key],
        ),
      ),
    ).rejects.toThrow(/duplicate key/i);

    const manage = (user: string, assignee: string) => asUser(db, user, () =>
      db.query<{ status: string; assigned_to: string }>(
        `update public.handoffs set status = 'acknowledged', assigned_to = $2
         where idempotency_key = $1 returning status, assigned_to`,
        [key, assignee],
      ),
    );
    expect((await manage(TEST_USERS.bob, TEST_USERS.bob)).rows).toEqual([]);
    expect((await manage(TEST_USERS.carol, TEST_USERS.carol)).rows).toEqual([]);
    await expect(manage(TEST_USERS.alice, TEST_USERS.carol)).rejects.toThrow(/foreign key/i);
    expect((await manage(TEST_USERS.alice, TEST_USERS.bob)).rows).toEqual([
      { status: "acknowledged", assigned_to: TEST_USERS.bob },
    ]);
    await expect(asUser(db, TEST_USERS.alice, () =>
      db.query("update public.handoffs set reason = 'Replaced reason' where idempotency_key = $1", [key]),
    )).rejects.toThrow(/permission denied/i);
  });
  it("records one carrier call across duplicate events and keeps terminal outcomes", async () => {
    const record = (status: string, at: string) => db.query(
      `select public.record_phone_call_event($1,$2,'fixture','call-one','inbound',$3,$4,null)`,
      [acmeId, employeeId, status, at],
    );
    await asService(db, async () => {
      await record("ringing", "2026-11-25T00:00:00Z");
      await record("answered", "2026-11-25T00:01:00Z");
      await record("ended", "2026-11-25T00:01:30Z");
      await record("ringing", "2026-11-25T00:01:40Z");
    });
    const read = () => db.query("select status from public.phone_calls where carrier_call_id='call-one'");
    expect((await asUser(db, TEST_USERS.alice, read)).rows).toEqual([{ status: "ended" }]);
    await asService(db, async () => {
      await record("completed", "2026-11-25T00:02:00Z");
      await record("completed", "2026-11-25T00:02:00Z");
      await record("ringing", "2026-11-25T00:03:00Z");
    });
    expect((await asUser(db, TEST_USERS.alice, read)).rows).toEqual([{ status: "completed" }]);
    expect((await asUser(db, TEST_USERS.carol, read)).rows).toEqual([]);
    await expect(asUser(db, TEST_USERS.alice, () => record("answered", "2026-11-25T00:04:00Z")))
      .rejects.toThrow(/permission denied/i);
  });
  it("binds one transcript to an answered inbound leg and serializes speech turns", async () => {
    const leg = "leg-transcript";
    const event = (status: string) => asService(db, () => db.query(
      "select public.record_phone_call_event($1,$2,'exotel-leg',$3,'inbound',$4,clock_timestamp(),null)",
      [acmeId, employeeId, leg, status],
    ));
    const begin = async (turn: number, digest: string, organization = acmeId) => {
      const reply = await asService(db, () => db.query<{ state: { kind: string; text?: string; conversationId?: string } }>(
        "select public.begin_inbound_phone_turn($1,$2,$3,$4,$5,'Hello from Ava') as state",
        [organization, employeeId, leg, turn, digest],
      ));
      return reply.rows[0]!.state;
    };
    await event("ringing");
    expect(await begin(0, "start")).toEqual({ kind: "unavailable" });
    await event("answered");
    expect(await begin(0, "start", TEST_USERS.carol)).toEqual({ kind: "unavailable" });
    expect(await begin(1, "question")).toEqual({ kind: "conflict" });
    expect(await begin(0, "start")).toEqual({ kind: "reply", text: "Hello from Ava" });
    expect(await begin(0, "start")).toEqual({ kind: "reply", text: "Hello from Ava" });
    const first = await begin(1, "question");
    expect(first.kind).toBe("generate");
    expect(await begin(1, "question")).toEqual({ kind: "conflict" });
    expect(await begin(2, "follow-up")).toEqual({ kind: "conflict" });
    const finish = (turn: number, reply: string) => asService(db, () => db.query(
      "select public.finish_inbound_phone_turn($1,$2,$3) as ok", [first.conversationId, turn, reply],
    ));
    expect((await finish(1, "It costs ₹200.")).rows).toEqual([{ ok: true }]);
    expect(await begin(1, "question")).toEqual({ kind: "reply", text: "It costs ₹200." });
    expect(await begin(1, "different question")).toEqual({ kind: "conflict" });
    expect(await begin(2, "follow-up")).toEqual(first);
    await event("ended");
    expect((await finish(2, "Final reply")).rows).toEqual([{ ok: false }]);
    expect(await begin(3, "another")).toEqual({ kind: "unavailable" });
    const transcript = () => db.query("select channel,status from public.conversations where id=$1", [first.conversationId]);
    expect((await asUser(db, TEST_USERS.alice, transcript)).rows).toEqual([{ channel: "phone", status: "closed" }]);
    expect((await asUser(db, TEST_USERS.carol, transcript)).rows).toEqual([]);
    await expect(asUser(db, TEST_USERS.alice, () => db.query(
      "select public.begin_inbound_phone_turn($1,$2,$3,0,'','hello')", [acmeId, employeeId, leg],
    ))).rejects.toThrow(/permission denied/i);
  });

  it("claims one audio dispatch per active answered leg", async () => {
    await asService(db, async () => {
      await db.query("select public.record_phone_call_event($1,$2,'exotel-leg','audio-leg','inbound','answered',now(),null)", [acmeId,employeeId]);
      const transition = (state: string, org = acmeId) => db.query(
        "select public.transition_inbound_audio($1,$2,'audio-leg',$3) as ok", [org,employeeId,state],
      );
      expect((await transition("starting", TEST_USERS.carol)).rows).toEqual([{ ok: false }]);
      expect((await transition("starting")).rows).toEqual([{ ok: true }]);
      expect((await transition("starting")).rows).toEqual([{ ok: false }]);
      expect((await transition("unconfirmed")).rows).toEqual([{ ok: true }]);
      expect((await transition("starting")).rows).toEqual([{ ok: false }]);
    });
  });

  it("records cancellation after an opt-out between reservation and dispatch and cannot replay the decision",async()=>{
    const id="e1111111-1111-4111-8111-111111111111";
    const who=TEST_USERS.alice;
    const phone="+919345678918";
    const digest="4".repeat(64);
    const values=[id,acmeId,employeeId,who,digest];
    const reserve=()=>db.query("select public.reserve_outbound_phone($1,$2,$3,$4,$5) as ok",values);
    const verify=()=>db.query("select public.screen_requested_callback($1,$2,$3,$4,$5,encode(sha256(convert_to($2::uuid::text||'/'||$6,'UTF8')),'hex')) as result",[...values,phone]);
    expect((await asService(db,reserve)).rows).toEqual([{ok:true}]);
    await db.query("insert into campaign_leads(organization_id,name,phone,opted_out_at) values ($1,'Withdrawn',$2,now())",[acmeId,phone]);
    await expect(asUser(db,who,verify)).rejects.toMatchObject({code:"42501"});
    expect((await asService(db,verify)).rows).toEqual([{result:"suppressed"}]);
    expect((await asService(db,verify)).rows).toEqual([{result:"unavailable"}]);
    expect((await asUser(db,who,()=>db.query("select state,suppressed_at is not null as cancelled from phone_outbound_attempts where id=$1",[id]))).rows).toEqual([{state:"rejected",cancelled:true}]);
  });

  it("waits for a carrier ring event and preserves its earliest timestamp across late acknowledgements", async () => {
    const id = "e2111111-1111-4111-8111-111111111111";
    const digest = "6".repeat(64);
    const reserve = () => db.query("select public.reserve_outbound_phone($1,$2,$3,$4,$5) as ok",
      [id, acmeId, employeeId, TEST_USERS.alice, digest]);
    const progress = (status: string, seconds: number, leg = "timing-test") =>
      db.query("select public.record_callback_progress($1,$2,$3,$4,$5,$6,to_timestamp($7)) as ok",
        [id, acmeId, employeeId, digest, leg, status, seconds]);
    const history = () => db.query("select first_ring_at, state from public.phone_outbound_attempts where id=$1", [id]);
    expect((await asService(db, reserve)).rows).toEqual([{ ok: true }]);
    await expect(asUser(db, TEST_USERS.alice, () => progress("ringing", 1))).rejects.toMatchObject({code:"42501"});
    await asService(db, async () => {
      expect((await progress("accepted", 1)).rows).toEqual([{ ok: true }]);
      expect((await progress("connecting", 2)).rows).toEqual([{ ok: true }]);
    });
    expect((await asUser(db, TEST_USERS.alice, history)).rows).toEqual([{state:"accepted", first_ring_at:null}]);
    const calls = () => db.query("select status from public.phone_calls where carrier_call_id='timing-test'");
    expect((await calls()).rows).toEqual([]);
    await asService(db, async () => {
      expect((await progress("ringing", 3, "wrong-leg")).rows).toEqual([{ ok: false }]);
      for (const [status, seconds] of [["answered",8],["ringing",5],["accepted",7],["ringing",4],["ringing",6]] as const)
        expect((await progress(status, seconds)).rows).toEqual([{ ok: true }]);
    });
    expect((await calls()).rows).toEqual([{status:"answered"}]);
    expect((await history()).rows).toEqual([{state:"accepted", first_ring_at:new Date(4000)}]);
  });

  it("binds one authorized callback attempt and reconciles early events without losing a refusal", async () => {
    const id = "f1111111-1111-4111-8111-111111111111";
    const digest = "7".repeat(64);
    const leg = "callback-leg";
    const reserve = (actor: string) => db.query(
      "select public.reserve_outbound_phone($1,$2,$3,$4,$5) as ok", [id, acmeId, employeeId, actor, digest],
    );
    const record = (state: string, sid: string | null = null, key = digest, status = "answered") => db.query(
      "select public.record_outbound_phone($1,$2,$3,$4,$5,$6,$7,clock_timestamp()) as ok",
      [id, acmeId, employeeId, key, state, sid, status],
    );
    const begin = async (turn: number) => (await db.query<{ state: { conversationId?: string } }>(
      "select public.begin_phone_turn($1,$2,$3,$4,'repeat-proof','Requested callback','outbound') as state",
      [acmeId, employeeId, leg, turn],
    )).rows[0]?.state;
    const hangup = () => db.query("select public.claim_phone_hangup($1,$2,$3) as ok", [acmeId, employeeId, leg]);
    await asService(db, async () => {
      expect((await reserve(TEST_USERS.bob)).rows).toEqual([{ ok: false }]);
      expect((await reserve(TEST_USERS.alice)).rows).toEqual([{ ok: true }]);
      expect((await reserve(TEST_USERS.alice)).rows).toEqual([{ ok: false }]);
      expect((await record("accepted", leg, "8".repeat(64))).rows).toEqual([{ ok: false }]);
      expect((await record("accepted", leg)).rows).toEqual([{ ok: true }]);
      expect((await record("accepted", "unrelated-leg")).rows).toEqual([{ ok: false }]);
      expect((await record("uncertain")).rows).toEqual([{ ok: false }]);
      expect((await record("accepted", leg, digest, "ringing")).rows).toEqual([{ ok: true }]);
      expect(await begin(0)).toEqual({ kind: "reply", text: "Requested callback" });
      expect((await hangup()).rows).toEqual([{ ok: false }]);
      const next = await begin(1);
      expect(next).toMatchObject({ kind: "generate" });
      expect(await begin(1)).toEqual({ kind: "conflict" });
      await db.exec("reset role");
      await db.query("update public.phone_turn_cursors set claimed_at=now()-interval '2 minutes' where call_id=(select id from public.phone_calls where carrier_call_id=$1)", [leg]);
      await db.exec("set role service_role");
      expect(await begin(1)).toMatchObject({ kind: "reply", text: expect.stringContaining("could not verify") });
      expect((await db.query("select public.finish_phone_turn($1,1,'Late reply',false) as ok", [next?.conversationId])).rows).toEqual([{ ok: false }]);
      expect(await begin(2)).toMatchObject({ kind: "generate" });
      await db.query("select public.finish_phone_turn($1,2,'Goodbye',true)", [next?.conversationId]);
      expect(await begin(2)).toEqual({ kind: "reply", text: "Goodbye", endCall: true });
      expect(await begin(3)).toEqual({ kind: "conflict" });
      expect((await hangup()).rows).toEqual([{ ok: true }]);
      expect((await hangup()).rows).toEqual([{ ok: false }]);
      const outcome = (value: string | null, org = acmeId) => db.query(
        "select public.phone_hangup_outcome($1,$2,$3,$4) as result", [org, employeeId, leg, value]);
      expect((await outcome(null)).rows).toEqual([{ result: null }]);
      expect((await outcome("uncertain")).rows).toEqual([{ result: "uncertain" }]);
      expect((await outcome("accepted")).rows).toEqual([{ result: "uncertain" }]);
      expect((await outcome(null, TEST_USERS.carol)).rows).toEqual([{ result: null }]);
    });
    const attempts = () => db.query("select id,state from public.phone_outbound_attempts where id=$1", [id]);
    expect((await asUser(db, TEST_USERS.alice, attempts)).rows).toEqual([{ id, state: "accepted" }]);
    expect((await asUser(db, TEST_USERS.carol, attempts)).rows).toEqual([]);
    await expect(asUser(db, TEST_USERS.alice, () =>
      db.query("select recipient_digest from public.phone_outbound_attempts"))).rejects.toThrow(/permission denied/i);
  });

  it("adds a WhatsApp reply once and checks recipient, conversation, and tenant before linking it", async () => {
    const fixture = await asService(db, async () => {
      async function createFollowUp(tag: string, channel: "internal" | "web") {
        const session = channel === "web" ? (await db.query<{ id: string }>(
          "insert into public.employee_sessions(organization_id,employee_id,token_hash) values($1,$2,$3) returning id",
          [acmeId, employeeId, tag.repeat(64)],
        )).rows[0]!.id : null;
        const thread = (await db.query<{ id: string }>(
          "insert into public.conversations(organization_id,employee_id,session_id,channel) values($1,$2,$3,$4) returning id",
          [acmeId, employeeId, session, channel],
        )).rows[0]!.id;
        const handoff = (await db.query<{ id: string }>(
          "insert into public.handoffs(organization_id,employee_id,conversation_id,reason,idempotency_key) values($1,$2,$3,'Approved callback request',gen_random_uuid()) returning id",
          [acmeId, employeeId, thread],
        )).rows[0]!.id;
        return { thread, handoff };
      }
      return {
        first: await createFollowUp("1", "web"), second: await createFollowUp("2", "web"),
        rehearsal: await createFollowUp("3", "internal"),
      };
    });
    const phone = "12345";
    const recipient = "9".repeat(64);
    const reserve = (id: string, actor: string = TEST_USERS.alice) => db.query(
      "select public.reserve_whatsapp_followup($1,$2,$3,$4,$5) as ok", [id, acmeId, actor, phone, recipient],
    );
    const accepted = (id: string, sent: string) => db.query(
      "select public.finish_whatsapp_followup($1,$2,'accepted',$3) as ok", [id, acmeId, sent],
    );
    const record = (id: string, quoted: string | null, digest = recipient, org = acmeId) => db.query(
      "select public.record_whatsapp_reply($1,$2,$3,$4,$5,'Please explain.') as state",
      [org, phone, digest, id, quoted],
    );
    await asService(db, async () => {
      expect((await reserve(fixture.rehearsal.handoff)).rows).toEqual([{ ok: false }]);
      expect((await reserve(fixture.first.handoff, TEST_USERS.bob)).rows).toEqual([{ ok: false }]);
      expect((await reserve(fixture.first.handoff)).rows).toEqual([{ ok: true }]);
      expect((await reserve(fixture.first.handoff)).rows).toEqual([{ ok: false }]);
      expect((await record("pending", "first-sent")).rows).toEqual([{ state: "retry" }]);
      expect((await accepted(fixture.first.handoff, "first-sent")).rows).toEqual([{ ok: true }]);
      expect((await record("unquoted-first", null)).rows).toEqual([{ state: "recorded" }]);
      expect((await reserve(fixture.second.handoff)).rows).toEqual([{ ok: true }]);
      expect((await accepted(fixture.second.handoff, "second-sent")).rows).toEqual([{ ok: true }]);
      expect((await record("ambiguous", null)).rows).toEqual([{ state: "ignored" }]);
      expect((await record("unrelated-quote", "unknown")).rows).toEqual([{ state: "ignored" }]);
      expect((await record("wrong-recipient", "first-sent", "8".repeat(64))).rows).toEqual([{ state: "ignored" }]);
      expect((await record("other-org", "first-sent", recipient, TEST_USERS.carol)).rows).toEqual([{ state: "ignored" }]);
      expect((await record("quoted", "second-sent")).rows).toEqual([{ state: "recorded" }]);
      expect((await record("quoted", "second-sent")).rows).toEqual([{ state: "ignored" }]);
    });
    const reads = () => db.query(
      "select role,content from public.messages where conversation_id=$1 order by created_at,role", [fixture.second.thread],
    );
    expect((await asUser(db, TEST_USERS.alice, reads)).rows).toEqual([
      { role: "system", content: "WhatsApp follow-up accepted by Meta." },
      { role: "user", content: "Please explain." },
    ]);
    expect((await asUser(db, TEST_USERS.carol, reads)).rows).toEqual([]);
    await expect(asUser(db, TEST_USERS.alice, () =>
      db.query("select recipient_digest from public.whatsapp_followups"))).rejects.toThrow(/permission denied/i);
  });

  it("requires a confirmed action and prevents overlapping holds on the same calendar", async () => {
    const calendar = "b".repeat(64);
    const tomorrow = Date.now() + 24 * 60 * 60_000;
    const start = new Date(tomorrow).toISOString();
    const end = new Date(tomorrow + 30 * 60_000).toISOString();
    const next = new Date(tomorrow + 60 * 60_000).toISOString();
    const hold = (key: string, conversation: string, from = start, to = end) => db.query(
      "select public.reserve_calendar_booking($1,$2,$3,$4,$5,$6,$7) as ok",
      [key, acmeId, employeeId, conversation, calendar, from, to],
    );
    const finish = (key: string, state: string) => db.query(
      "select public.finish_calendar_booking($1,$2,$3) as ok", [key, acmeId, state],
    );

    await asService(db, async () => {
      const conversation = (await db.query<{ id: string }>(
        "insert into public.conversations(organization_id,employee_id,channel) values($1,$2,'internal') returning id",
        [acmeId, employeeId],
      )).rows[0]!.id;
      const digest = "4".repeat(64);
      async function propose(from = start, to = end) {
        return (await db.query<{ id: string; idempotency_key: string }>(
          `insert into public.brain_actions(organization_id,employee_id,conversation_id,tool_name,arguments,
            status,confirmation_token_hash,confirmation_expires_at)
            values($1,$2,$3,'book_calendar_slot',$4,'proposed',$5,now()+interval '10 minutes')
            returning id,idempotency_key`,
          [acmeId, employeeId, conversation, JSON.stringify({ start: from, end: to }), digest],
        )).rows[0]!;
      }
      async function confirm(id: string) {
        await db.query("select public.confirm_and_claim_brain_action($1,$2,gen_random_uuid())", [id, digest]);
      }
      const first = await propose();
      const second = await propose();
      const subsequent = await propose(end, next);
      expect((await hold(first.idempotency_key, conversation)).rows).toEqual([{ ok: false }]);
      await confirm(first.id);
      await confirm(second.id);
      await confirm(subsequent.id);
      expect((await hold(first.idempotency_key, conversation, end, next)).rows).toEqual([{ ok: false }]);
      expect((await hold(first.idempotency_key, conversation)).rows).toEqual([{ ok: true }]);
      expect((await hold(first.idempotency_key, conversation)).rows).toEqual([{ ok: false }]);
      expect((await hold(second.idempotency_key, conversation)).rows).toEqual([{ ok: false }]);
      expect((await hold(subsequent.idempotency_key, conversation, end, next)).rows).toEqual([{ ok: true }]);
      expect((await finish(first.idempotency_key, "rejected")).rows).toEqual([{ ok: true }]);
      expect((await hold(second.idempotency_key, conversation)).rows).toEqual([{ ok: true }]);
      expect((await finish(second.idempotency_key, "uncertain")).rows).toEqual([{ ok: true }]);
      expect((await db.query("select public.calendar_slot_clear($1,$2,$3) as free", [calendar, start, end])).rows)
        .toEqual([{ free: false }]);
    });
    await expect(asUser(db, TEST_USERS.alice, () =>
      db.query("select public.calendar_slot_clear($1,$2,$3)", [calendar, start, end]))).rejects.toThrow(/permission denied/i);
  });

});
