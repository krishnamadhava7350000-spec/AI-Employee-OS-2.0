import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { asService, asUser, createOrg, createTestDb, TEST_USERS } from "./helpers/db";

let db: PGlite;
let org: string;
let employee: string;

beforeAll(async () => {
  db = await createTestDb();
  org = await asUser(db, TEST_USERS.alice, () => createOrg(db, "Receipt tests", "receipt-tests"));
  const result = await asUser(db, TEST_USERS.alice, () => db.query<{id:string}>(
    "insert into public.ai_employees (organization_id,name,role_title,persona) values ($1,'Aria','Bookings','Helps with appointment requests') returning id", [org],
  ));
  employee = result.rows[0]!.id;
}, 60_000);

afterAll(async () => { await db?.close(); });

it.each(["request_human_handoff", "book_calendar_slot"])(
  "commits %s and its customer receipt before a restarted worker can observe the effect", async (tool) => {
    const conversation = randomUUID(), action = randomUUID(), key = randomUUID(), lease = randomUUID();
    const hash = "d".repeat(64);
    const start = new Date(Date.now()+86400000).toISOString();
    const end = new Date(Date.parse(start)+1800000).toISOString();
    await asService(db, async () => {
      await db.query("insert into public.conversations (id,organization_id,employee_id,channel) values ($1,$2,$3,'internal')", [conversation,org,employee]);
      await db.query(`insert into public.brain_actions (id, organization_id, employee_id, conversation_id, tool_name,
        arguments, status, confirmation_token_hash, confirmation_expires_at, idempotency_key)
        values ($1,$2,$3,$4,$5,$6,'proposed',$7,now()+interval '10 minutes',$8)`,
      [action,org,employee,conversation,tool,JSON.stringify({start,end,reason:"Customer asked"}),hash,key]);
      const claim = await db.query("select id from public.confirm_and_claim_brain_action($1,$2,$3,30)", [action,hash,lease]);
      expect(claim.rows).toHaveLength(1);
      if (tool === "request_human_handoff") {
        await db.query(`insert into public.handoffs (organization_id, employee_id, conversation_id, reason, idempotency_key)
          values ($1,$2,$3,'Customer asked for follow-up',$4)`, [org,employee,conversation,key]);
      } else {
        const reserved = await db.query("select public.reserve_calendar_booking($1,$2,$3,$4,$5,$6,$7) as ok",
          [key,org,employee,conversation,"c".repeat(64),start,end]);
        expect(reserved.rows).toEqual([{ok:true}]);
        expect((await db.query("select status from public.brain_actions where id=$1",[action])).rows).toEqual([{status:"executing"}]);
        expect((await db.query("select public.finish_calendar_booking($1,$2,'booked') as ok",[key,org])).rows).toEqual([{ok:true}]);
      }
    });

    // Fresh request after the effect. No caller-side completion RPC or message
    // insert has run. Durable evidence and conversation history must agree.
    await asService(db, async () => {
      const row = (await db.query<{status:string; execution_result:{summary:string;reference:string;verified:boolean}}>(
        "select status,execution_result from public.brain_actions where id=$1",[action],
      )).rows[0]!;
      expect(row).toMatchObject({status:"executed",execution_result:{verified:true,timelineRecorded:true}});
      const messages = await db.query<{content:string;metadata:Record<string,unknown>}>(
        "select content,metadata from public.messages where conversation_id=$1 and metadata->>'actionId'=$2", [conversation,action],
      );
      expect(messages.rows).toHaveLength(1);
      expect(messages.rows[0]).toMatchObject({content:row.execution_result.summary+" Reference "+row.execution_result.reference+".",
        metadata:{actionId:action,toolName:tool,verified:true}});
      if (tool === "request_human_handoff") {
        expect(row.execution_result.summary).toBe("Your follow-up request is recorded for a teammate to review.");
        expect((await db.query("select status from public.conversations where id=$1",[conversation])).rows).toEqual([{status:"handoff"}]);
      }
      expect((await db.query("select id from public.confirm_and_claim_brain_action($1,$2,$3,30)",[action,hash,randomUUID()])).rows).toHaveLength(0);
      expect((await db.query("select public.fail_brain_action($1,$2,1,'late failure') as ok",[action,lease])).rows).toEqual([{ok:false}]);
    });
  },
);

it("lets exactly one of two simultaneous confirmations win the action lease", async () => {
  const conversation = randomUUID(), action = randomUUID(), key = randomUUID();
  const hash = "e".repeat(64);
  const firstLease = randomUUID(), secondLease = randomUUID();
  await asService(db, async () => {
    await db.query("insert into public.conversations (id,organization_id,employee_id,channel) values ($1,$2,$3,'internal')", [conversation, org, employee]);
    await db.query(`insert into public.brain_actions (id, organization_id, employee_id, conversation_id, tool_name,
      arguments, status, confirmation_token_hash, confirmation_expires_at, idempotency_key)
      values ($1,$2,$3,$4,'request_human_handoff',$5,'proposed',$6,now()+interval '10 minutes',$7)`,
    [action, org, employee, conversation, JSON.stringify({ reason: "Customer asked" }), hash, key]);
  });

  // PGlite has one connection, so the two statements run one after the other.
  // Both calls are still sent before either reply arrives: the RPC itself must
  // pick one winner, not the test.
  const results = await asService(db, () => Promise.all([
    db.query<{ id: string; status: string; lease_owner: string; fencing_token: number }>(
      "select * from public.confirm_and_claim_brain_action($1,$2,$3,30)", [action, hash, firstLease]),
    db.query<{ id: string; status: string; lease_owner: string; fencing_token: number }>(
      "select * from public.confirm_and_claim_brain_action($1,$2,$3,30)", [action, hash, secondLease]),
  ]));
  const winners = results.filter((result) => result.rows.length === 1);
  const losers = results.filter((result) => result.rows.length === 0);
  expect(winners).toHaveLength(1);
  expect(losers).toHaveLength(1);
  expect(winners[0]!.rows[0]).toMatchObject({ status: "executing", fencing_token: 1 });
  expect([firstLease, secondLease]).toContain(winners[0]!.rows[0]!.lease_owner);

  await asService(db, async () => {
    const stored = await db.query<{ status: string; lease_owner: string; fencing_token: number; confirmed_at: string | null }>(
      "select status,lease_owner,fencing_token,confirmed_at from public.brain_actions where id=$1", [action]);
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0]).toMatchObject({ status: "executing", lease_owner: winners[0]!.rows[0]!.lease_owner, fencing_token: 1 });
    expect(stored.rows[0]!.confirmed_at).toBeTruthy();
  });
});

it("keeps the receipt trigger private", async () => {
  for (const role of ["authenticated","anon","service_role"]) {
    const result = await db.query("select has_function_privilege($1,'public.record_verified_brain_effect()','EXECUTE') as allowed",[role]);
    expect(result.rows).toEqual([{allowed:false}]);
  }
});
