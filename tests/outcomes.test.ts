import { bookingRegression } from "@/lib/booking-regression";
import { expect, it } from "vitest";
import { asUser, createOrg, createTestDb, TEST_USERS } from "./helpers/db";

it("keeps sentiment separate from receipts and reconciles every customer session exactly once", async () => {
  const db = await createTestDb();
  try {
    const owner = TEST_USERS.alice;
    const org = await asUser(db, owner, () => createOrg(db, "Review team", "review-team"));
    const employee = (
      await db.query<{ id: string }>(
        "insert into ai_employees (organization_id,created_by,name,role_title,persona) values ($1,$2,'Amy','Host','Answer questions') returning id",
        [org, owner],
      )
    ).rows[0]!.id;
    const sessions = (
      await db.query<{ id: string }>(
        "insert into conversations (organization_id,employee_id,channel,status) select $1,$2,'phone',case when i=4 then 'closed' else 'open' end from generate_series(1,5) i returning id",
        [org, employee],
      )
    ).rows.map((r) => r.id);
    const [verified, unverified, transferred] = sessions;
    await db.query(
      "insert into conversations (organization_id,employee_id,channel) values ($1,$2,'internal')",
      [org, employee],
    );
    await db.query(
      `with actions as (
      insert into brain_actions (organization_id,employee_id,conversation_id,tool_name,arguments,status,execution_result)
      values ($1,$2,$3,'book_calendar_slot','{}','executed','{"verified":true}'),
             ($1,$2,$4,'book_calendar_slot','{}','executed','{"verified":true}')
      returning idempotency_key,conversation_id,organization_id)
      insert into calendar_bookings(action_key,organization_id,calendar_key,starts_at,ends_at,state)
      select idempotency_key,organization_id,repeat('c',64),now(),now()+interval '30 minutes','booked'
      from actions where conversation_id=$3`,
      [org, employee, verified, unverified],
    );
    await db.query(
      `insert into handoffs (organization_id,employee_id,conversation_id,reason,idempotency_key)
      values ($1,$2,$3,'Please call back',gen_random_uuid())`,
      [org, employee, transferred],
    );
    const totals = () => db.query("select workspace_outcomes($1,7,null) as counts", [org]);
    await expect(asUser(db, TEST_USERS.carol, totals)).rejects.toThrow(/Manager/);
    const review = () => db.query("select review_outcome($1,$2,'positive')", [org, unverified]);
    await expect(asUser(db, TEST_USERS.carol, review)).rejects.toThrow(/Manager/);
    await asUser(db, owner, review);
    const result = await asUser(db, owner, () =>
      db.query("select workspace_outcomes($1,7,$2)->'fixture' as fixture", [org, unverified]),
    );
    const example = bookingRegression(result.rows[0]!.fixture)!;
    expect(example.explanation).toContain("No calendar slot");
    expect(example.sql).toBe(
      "select public.booking_check('executed',true,null) = 'missing_slot' as reproduced;\n",
    );
    expect((await asUser(db, owner, () => db.query(example.sql))).rows).toEqual([{ reproduced: true }]);
    expect(bookingRegression({ ...(result.rows[0]!.fixture as object), transcript: "sensitive" })).toBeNull();
    expect(bookingRegression({ ...(result.rows[0]!.fixture as object), slot: "unknown" })).toBeNull();
    const saved = () => db.query("select sentiment,verdict,reason from conversation_reviews");
    expect((await asUser(db, TEST_USERS.carol, saved)).rows).toEqual([]);
    expect((await asUser(db, owner, saved)).rows).toEqual([
      { sentiment: "positive", verdict: "unresolved", reason: "booking_unverified" },
    ]);
    expect((await asUser(db, owner, totals)).rows[0]).toEqual({
      counts: { total: 5, resolved: 1, unresolved: 1, escalated: 1, abandoned: 1, unknown: 1 },
    });
    await expect(
      asUser(db, owner, () => db.query("select workspace_outcomes($1,365,null)", [org])),
    ).rejects.toThrow(/period/);
  } finally {
    await db.close();
  }
});
