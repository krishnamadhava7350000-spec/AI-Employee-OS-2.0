import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseAnalyticsPeriod, type AnalyticsReport } from "@/lib/data/analytics";
import { asUser, createOrg, createTestDb, TEST_USERS } from "./helpers/db";

let db: PGlite;
let org: string;
let otherOrg: string;
let employee: string;

function report(organization: string, days: number, user: string = TEST_USERS.alice) {
  return asUser(db, user, async () => (await db.query<{ report: AnalyticsReport }>(
    "select public.workspace_analytics($1, $2) as report", [organization, days],
  )).rows[0]!.report);
}

describe("Workspace analytics", () => {
  beforeAll(async () => {
    db = await createTestDb();
    org = await asUser(db, TEST_USERS.alice, () => createOrg(db, "Analytics workspace", "analytics-workspace"));
    otherOrg = await asUser(db, TEST_USERS.carol, () => createOrg(db, "Other workspace", "other-workspace"));
    const employees = await db.query<{ id: string }>(
      `insert into public.ai_employees (organization_id, name, role_title, persona, created_by)
       values ($1, 'Aria', 'Sales assistant', 'Speak in short phrases', $2),
              ($3, 'Other Aria', 'Sales assistant', 'Speak in short phrases', $4) returning id`,
      [org, TEST_USERS.alice, otherOrg, TEST_USERS.carol],
    );
    employee = employees.rows[0]!.id;
    const otherEmployee = employees.rows[1]!.id;
    await db.query("insert into public.memberships (organization_id, user_id, role) values ($1, $2, 'member')", [org, TEST_USERS.bob]);

    const sessions = await db.query<{ id: string }>(
      `insert into public.employee_sessions (organization_id, employee_id, token_hash)
       values ($1, $2, repeat('a', 64)), ($1, $2, repeat('b', 64)) returning id`, [org, employee],
    );
    const data = await db.query<{ id: string }>(
      `with dates as (select ((now() at time zone 'Asia/Kolkata')::date - 6)::timestamp at time zone 'Asia/Kolkata' as edge)
       insert into public.conversations (organization_id, employee_id, session_id, channel, started_at)
       select $1::uuid, $2::uuid, $3::uuid, 'web'::public.conversation_channel, edge from dates
       union all select $1, $2, $4::uuid, 'web', edge - interval '1 second' from dates
       union all select $1, $2, null, 'phone', edge + interval '1 second' from dates
       union all select $1, $2, null, 'internal', edge + interval '1 hour' from dates
       union all select $5::uuid, $6::uuid, null, 'phone', edge from dates
       union all select $1, $2, null, 'phone', now() + interval '1 day' from dates returning id`,
      [org, employee, sessions.rows[0]!.id, sessions.rows[1]!.id, otherOrg, otherEmployee],
    );
    const [web, previousWeb, phone, playground] = data.rows.map((row) => row.id);
    await db.query(
      `insert into public.brain_actions (organization_id, employee_id, conversation_id, tool_name, arguments, status, execution_result, error, updated_at)
       values ($1, $2, $3, 'request_human_handoff', '{}', 'executed', '{"verified":true}', null, now()),
              ($1, $2, $4, 'book_calendar_slot', '{}', 'executed', '{"verified":true}', null, now()),
              ($1, $2, $5, 'book_calendar_slot', '{}', 'executed', '{"verified":false}', null, now()),
              ($1, $2, $3, 'check_calendar_slot', '{}', 'executed', '{"verified":true}', null, now()),
              ($1, $2, $6, 'request_human_handoff', '{}', 'executed', '{"verified":true}', null, now()),
              ($1, $2, $3, 'request_human_handoff', '{}', 'failed', null, 'provider error', now()),
              ($1, $2, $3, 'book_calendar_slot', '{}', 'executed', '{"verified":true}', null, now() - interval '8 days')`,
      [org, employee, web, previousWeb, phone, playground],
    );
    await db.query(
      `insert into public.phone_calls (organization_id, employee_id, carrier, carrier_call_id, direction, status, occurred_at, duration_seconds)
       values ($1, $2, 'exotel', 'timed', 'inbound', 'completed', now(), 95),
              ($1, $2, 'exotel', 'known-zero', 'outbound', 'completed', now(), 0),
              ($1, $2, 'exotel', 'unknown', 'outbound', 'completed', now(), null),
              ($1, $2, 'exotel', 'not-completed', 'outbound', 'busy', now(), 7),
              ($1, $2, 'exotel-leg', 'timed', 'inbound', 'completed', now(), 95),
              ($1, $2, 'exotel', 'out-of-period', 'inbound', 'completed', now() - interval '8 days', 72),
              ($3, $4, 'exotel', 'timed', 'inbound', 'completed', now(), 350)`,
      [org, employee, otherOrg, otherEmployee],
    );
  }, 60_000);

  afterAll(async () => { await db?.close(); });

  it("uses India calendar boundaries and keeps Playground, verified outcomes, and duration coverage separate", async () => {
    const weekly = await report(org, 7);
    expect(weekly.days).toHaveLength(7);
    expect(weekly.days[0]).toEqual({ day: weekly.start_date, web: 1, phone: 1 });
    expect(weekly.days.at(-1)).toEqual({ day: weekly.end_date, web: 0, phone: 0 });
    expect(weekly.employees).toEqual([{
      id: employee, name: "Aria", web: 1, phone: 1, playground: 1, verified_actions: 2,
      completed_calls: 3, timed_calls: 2, call_seconds: 95,
    }]);
    expect((await report(org, 30)).employees[0]).toMatchObject({ web: 2, verified_actions: 3, call_seconds: 167 });
    expect((await report(otherOrg, 7, TEST_USERS.carol)).employees[0]).toMatchObject({ call_seconds: 350, phone: 1 });
  });

  it("rejects cross-workspace and member reads and invalid periods", async () => {
    await expect(report(otherOrg, 7)).rejects.toMatchObject({ code: "42501" });
    await expect(report(org, 7, TEST_USERS.bob)).rejects.toMatchObject({ code: "42501" });
    await expect(report(org, 365)).rejects.toMatchObject({ code: "22023" });
    expect(parseAnalyticsPeriod("90")).toBe(90);
    expect(parseAnalyticsPeriod(["7", "90"])).toBe(30);
  });
  it("keeps recipient identifiers, transcripts and tool arguments out of every analytics period", async () => {
    const tenants = [[org,TEST_USERS.alice],[otherOrg,TEST_USERS.carol]] as const;
    const markers = ["TEST-CALLER-4139", "TEST-CALLER-8236"];
    for (const [index, [tenant]] of tenants.entries()) {
      const marker = markers[index]!;
      const phone = "+91900000811" + index;
      const email = marker + "@example.test";
      markers.push(phone, email);
      await db.query("insert into public.campaign_leads(organization_id,name,phone) values ($1,$2,$3)", [tenant,marker,phone]);
      const saved = await db.query(`insert into public.messages (organization_id,conversation_id,role,content)
        select organization_id,id,'user',$2 from public.conversations where organization_id=$1 and channel in ('phone','web')`,
        [tenant, [marker,phone,email].join(" ")]);
      expect(saved.affectedRows).toBeGreaterThan(0);
      await db.query("update public.brain_actions set arguments=jsonb_build_object('contact',$2::text) where organization_id=$1",[tenant,email]);
    }
    for (const [tenant, user] of tenants) {
      for (const period of [7,30,90]) {
        const rows = await asUser(db,user,()=>db.query(
          "select public.workspace_analytics($1,$2) as activity, public.workspace_provider_usage($1,$2) as usage, public.workspace_outcomes($1,$2,null) as outcomes",
          [tenant,period]));
        expect(rows.rows).toHaveLength(1);
        for (const marker of markers) expect(JSON.stringify(rows.rows)).not.toContain(marker);
      }
    }
  });
});
