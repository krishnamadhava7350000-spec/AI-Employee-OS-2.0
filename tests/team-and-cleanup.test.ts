import { createHash } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, createOrg, createTestDb, TEST_USERS } from "./helpers/db";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

let db: PGlite;
let orgId: string;
let otherOrgId: string;

const alice = <T>(fn: () => Promise<T>) => asUser(db, TEST_USERS.alice, fn);
const bob = <T>(fn: () => Promise<T>) => asUser(db, TEST_USERS.bob, fn);
const carol = <T>(fn: () => Promise<T>) => asUser(db, TEST_USERS.carol, fn);

describe("A30, A38, and A31 database controls", () => {
  beforeAll(async () => {
    db = await createTestDb();
    orgId = await alice(() => createOrg(db, "Team Clinic", "team-clinic"));
    otherOrgId = await carol(() => createOrg(db, "Other Lab", "other-lab"));
  }, 120_000);

  afterAll(async () => {
    await db?.close();
  });

  it("A38: removes duplicate knowledge_chunks_document_idx while preserving unique index enforcement", async () => {
    const indexes = await db.query<{ indexname: string; indexdef: string }>(
      `select indexname, indexdef
       from pg_indexes
       where schemaname = 'public'
         and tablename = 'knowledge_chunks'
         and indexdef like '%(document_id, chunk_index)%'`,
    );
    expect(indexes.rows.map((r) => r.indexname)).toEqual(["knowledge_chunks_document_index_unique"]);

    const doc = await alice(() =>
      db.query<{ id: string }>(
        `insert into public.knowledge_documents (organization_id, title, source_type, content)
         values ($1, 'Policy PDF', 'text', 'Appointments start at nine every morning.')
         returning id`,
        [orgId],
      ),
    );
    const docId = doc.rows[0]!.id;

    await alice(() =>
      db.query(
        `insert into public.knowledge_chunks (organization_id, document_id, chunk_index, content, token_count)
         values ($1, $2, 0, 'Chunk zero', 3)`,
        [orgId, docId],
      ),
    );

    await expect(
      alice(() =>
        db.query(
          `insert into public.knowledge_chunks (organization_id, document_id, chunk_index, content, token_count)
           values ($1, $2, 0, 'Duplicate chunk zero', 4)`,
          [orgId, docId],
        ),
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("A30: enforces owner-only invitations, email matching, revocation, expiry, and last-owner protection", async () => {
    const rawToken = "ab".repeat(24);
    const tokenHash = sha256(rawToken);

    // Non-member and cross-tenant owner cannot invite into orgId.
    await expect(
      bob(() =>
        db.query("select public.create_organization_invitation($1, 'bob@example.com', 'member', $2, 24)", [
          orgId,
          tokenHash,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });

    await expect(
      carol(() =>
        db.query("select public.create_organization_invitation($1, 'carol@example.com', 'admin', $2, 24)", [
          orgId,
          tokenHash,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });

    const inviteResult = await alice(() =>
      db.query<{ id: string }>(
        "select public.create_organization_invitation($1, 'Bob@Example.com ', 'admin', $2, 24) as id",
        [orgId, tokenHash],
      ),
    );
    const inviteId = inviteResult.rows[0]!.id;
    expect(inviteId).toBeTruthy();

    // RLS hides orgId invitations from outsiders.
    expect((await bob(() => db.query("select id from public.organization_invitations"))).rows).toEqual([]);
    expect((await carol(() => db.query("select id from public.organization_invitations"))).rows).toEqual([]);

    // Wrong email recipient (carol@example.com) cannot accept Bob's invitation.
    await expect(
      carol(() => db.query("select public.accept_organization_invitation($1)", [tokenHash])),
    ).rejects.toMatchObject({ code: "42501" });

    // Bob accepts the matching invitation and becomes admin.
    const joined = await bob(() =>
      db.query<{ org: string }>("select public.accept_organization_invitation($1) as org", [tokenHash]),
    );
    expect(joined.rows[0]!.org).toBe(orgId);

    // Token cannot be replayed after acceptance.
    await expect(
      bob(() => db.query("select public.accept_organization_invitation($1)", [tokenHash])),
    ).rejects.toMatchObject({ code: "40001" });

    // Admin (Bob) still cannot send invitations or change roles (owner-only boundary).
    await expect(
      bob(() =>
        db.query("select public.create_organization_invitation($1, 'carol@example.com', 'member', $2, 24)", [
          orgId,
          sha256("other-token"),
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });

    // Owner cannot leave workspace without an owner.
    await expect(
      alice(() =>
        db.query("select public.update_organization_member_role($1, $2, 'member')", [
          orgId,
          TEST_USERS.alice,
        ]),
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      alice(() =>
        db.query("select public.remove_organization_member($1, $2)", [orgId, TEST_USERS.alice]),
      ),
    ).rejects.toMatchObject({ code: "23514" });

    // Promote Bob to owner, then Alice can safely step down to member, while Bob (now sole owner) is protected.
    await alice(() =>
      db.query("select public.update_organization_member_role($1, $2, 'owner')", [
        orgId,
        TEST_USERS.bob,
      ]),
    );
    await alice(() =>
      db.query("select public.update_organization_member_role($1, $2, 'member')", [
        orgId,
        TEST_USERS.alice,
      ]),
    );

    // Ordinary member (Alice now) cannot change roles, revoke, or invite.
    await expect(
      alice(() =>
        db.query("select public.update_organization_member_role($1, $2, 'owner')", [
          orgId,
          TEST_USERS.alice,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });

    // Sole owner (Bob) cannot demote or remove himself.
    await expect(
      bob(() =>
        db.query("select public.update_organization_member_role($1, $2, 'admin')", [
          orgId,
          TEST_USERS.bob,
        ]),
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      bob(() =>
        db.query("select public.remove_organization_member($1, $2)", [orgId, TEST_USERS.bob]),
      ),
    ).rejects.toMatchObject({ code: "23514" });

    // Revoked invitation grants no membership.
    const revokeToken = sha256("revoked-token");
    const revInvite = await bob(() =>
      db.query<{ id: string }>(
        "select public.create_organization_invitation($1, 'carol@example.com', 'member', $2, 24) as id",
        [orgId, revokeToken],
      ),
    );
    await bob(() =>
      db.query("select public.revoke_organization_invitation($1, $2)", [orgId, revInvite.rows[0]!.id]),
    );
    await expect(
      carol(() => db.query("select public.accept_organization_invitation($1)", [revokeToken])),
    ).rejects.toMatchObject({ code: "40001" });

    // Expired invitation grants no membership.
    const expToken = sha256("expired-token");
    const expInvite = await bob(() =>
      db.query<{ id: string }>(
        "select public.create_organization_invitation($1, 'carol@example.com', 'member', $2, 24) as id",
        [orgId, expToken],
      ),
    );
    await asService(db, () =>
      db.query("update public.organization_invitations set expires_at = now() - interval '1 hour' where id = $1", [
        expInvite.rows[0]!.id,
      ]),
    );
    await expect(
      carol(() => db.query("select public.accept_organization_invitation($1)", [expToken])),
    ).rejects.toMatchObject({ code: "22023" });

    // Cross-tenant owner (Carol in otherOrgId) cannot mutate orgId members.
    await expect(
      carol(() => db.query("select public.remove_organization_member($1, $2)", [orgId, TEST_USERS.alice])),
    ).rejects.toMatchObject({ code: "42501" });

    // Promote Alice back to owner so orgId state stays balanced.
    await bob(() =>
      db.query("select public.update_organization_member_role($1, $2, 'owner')", [
        orgId,
        TEST_USERS.alice,
      ]),
    );
    expect(otherOrgId).toBeTruthy();
  });

  it("A31: stages PDF provenance in reviewed_facts and serves only approved facts", async () => {
    const emp = await alice(() =>
      db.query<{ id: string }>(
        `insert into public.ai_employees (organization_id, name, role_title, persona, knowledge_access)
         values ($1, 'Nia', 'Reception', 'Answer from approved clinic guide.', 'all')
         returning id`,
        [orgId],
      ),
    );
    const employeeId = emp.rows[0]!.id;
    const digest = sha256("synthetic-pdf-bytes");

    await expect(
      carol(() =>
        db.query("select public.propose_source_facts($1, $2, 'pdf', $3)", [
          orgId,
          ["Unauthorized fact"],
          digest,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });

    await alice(() =>
      db.query("select public.propose_source_facts($1, $2, 'pdf', $3)", [
        orgId,
        ["Kestrel clinic opens at 8 AM.", "Kestrel clinic closes at noon on Friday."],
        digest,
      ]),
    );

    const staged = await alice(() =>
      db.query<{ id: string; content: string; source_kind: string; source_digest: string }>(
        `select id, content, source_kind, source_digest
         from public.reviewed_facts
         where organization_id = $1 and source_kind = 'pdf'
         order by created_at asc`,
        [orgId],
      ),
    );
    expect(staged.rows).toHaveLength(2);
    expect(staged.rows.every((r) => r.source_kind === "pdf" && r.source_digest === digest)).toBe(true);

    // Pending PDF facts are not retrieved before approval.
    const beforeApproval = await alice(() =>
      db.query(
        "select content from public.match_employee_knowledge($1, null, null, 'When does Kestrel clinic open?', 6)",
        [employeeId],
      ),
    );
    expect(beforeApproval.rows).toEqual([]);

    const approvedId = staged.rows[0]!.id;
    const rejectedId = staged.rows[1]!.id;
    await alice(() => db.query("select public.review_fact($1, $2, true)", [orgId, approvedId]));
    await alice(() => db.query("select public.review_fact($1, $2, false)", [orgId, rejectedId]));

    const afterApproval = await alice(() =>
      db.query<{ content: string }>(
        "select content from public.match_employee_knowledge($1, null, null, 'When does Kestrel clinic open?', 6)",
        [employeeId],
      ),
    );
    expect(afterApproval.rows).toEqual([{ content: "Kestrel clinic opens at 8 AM." }]);

    // Readiness check passes for service_role and rejects authenticated callers.
    await expect(alice(() => db.query("select public.launch_readiness_team_review()"))).rejects.toMatchObject({
      code: "42501",
    });
    const ready = await asService(db, () =>
      db.query<{ ok: boolean }>("select public.launch_readiness_team_review() as ok"),
    );
    expect(ready.rows).toEqual([{ ok: true }]);
  });
});
