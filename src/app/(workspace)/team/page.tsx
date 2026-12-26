import type { Metadata } from "next";
import {
  acceptInvitationAction,
  changeMemberRoleAction,
  removeMemberAction,
  revokeInvitationAction,
} from "@/app/(workspace)/team/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/workspace/page-header";
import { TeamInviteForm } from "@/components/workspace/team-invite-form";
import { ORG_ROLES, roleLabel } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { listOrganizationInvitations, listOrganizationMembers } from "@/lib/data/orgs";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Team" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const SAVED_MESSAGES: Record<string, string> = {
  revoked: "Invitation revoked. It can no longer grant workspace membership.",
  role: "Member role updated.",
  removed: "Member removed from this workspace.",
  joined: "Invitation accepted. Active workspace updated.",
};

export default async function TeamPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const context = await requireOrganizationContext();
  const isOwner = context.role === "owner";

  const [members, inviteResult, query] = await Promise.all([
    listOrganizationMembers(context.supabase, context.activeOrganization.id),
    isOwner
      ? listOrganizationInvitations(context.supabase, context.activeOrganization.id)
      : Promise.resolve({ invitations: [], migrationPending: false }),
    searchParams,
  ]);

  const ownerCount = members.filter((m) => m.role === "owner").length;
  const error = typeof query.error === "string" ? query.error : undefined;
  const savedKey = typeof query.saved === "string" ? query.saved : undefined;
  const savedMessage = savedKey ? SAVED_MESSAGES[savedKey] : undefined;

  return (
    <>
      <PageHeader
        eyebrow="Access"
        title="Team"
        description="Members of the active organization only. Invitations, role updates and removals require owner approval and keep at least one workspace owner."
        actions={
          <span className="badge">
            {members.length} {members.length === 1 ? "member" : "members"}
          </span>
        }
      />

      {savedMessage && (
        <div className="notice notice-success mb-4" role="status">
          {savedMessage}
        </div>
      )}
      {error && (
        <div className="notice notice-error mb-4" role="alert">
          {error}
        </div>
      )}
      {inviteResult.migrationPending && (
        <div className="notice mb-4" role="status">
          Pending database migration <code>20261223100000_team_management_and_cleanup.sql</code> is
          required to create or manage invitations and roles on this database.
        </div>
      )}

      <div className="space-y-4">
        <section className="panel overflow-hidden">
          <div className="panel-head">
            <h2 className="text-[13.5px] font-medium">Member directory</h2>
            <span className="badge">RLS scoped</span>
          </div>
          <div className="overflow-x-auto">
            <table className="member-table">
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  <th scope="col">Role</th>
                  <th scope="col">Joined</th>
                  {isOwner && <th scope="col">Manage</th>}
                </tr>
              </thead>
              <tbody>
                {members.map((member) => {
                  const isSoleOwner = member.role === "owner" && ownerCount <= 1;
                  return (
                    <tr key={member.user_id}>
                      <td data-label="Member">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-ink">
                            {member.email || "Email unavailable"}
                          </span>
                          {member.user_id === context.user.id && (
                            <span className="badge">You</span>
                          )}
                        </div>
                      </td>
                      <td data-label="Role">
                        <span
                          className={
                            member.role === "owner"
                              ? "badge badge-accent"
                              : "badge"
                          }
                        >
                          {roleLabel(member.role)}
                        </span>
                      </td>
                      <td data-label="Joined" className="whitespace-nowrap text-muted">
                        {formatDate(member.joined_at)}
                      </td>
                      {isOwner && (
                        <td data-label="Manage">
                          {isSoleOwner ? (
                            <span className="text-xs text-faint">Protected last owner</span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <form action={changeMemberRoleAction} className="flex items-center gap-1.5">
                                <input type="hidden" name="organizationId" value={context.activeOrganization.id} />
                                <input type="hidden" name="userId" value={member.user_id} />
                                <select
                                  name="role"
                                  aria-label={`Role for ${member.email}`}
                                  defaultValue={member.role}
                                  className="input h-8 min-w-[104px] py-1 text-xs"
                                >
                                  {ORG_ROLES.map((r) => (
                                    <option key={r} value={r}>
                                      {roleLabel(r)}
                                    </option>
                                  ))}
                                </select>
                                <SubmitButton className="btn btn-ghost btn-sm">
                                  Save role
                                </SubmitButton>
                              </form>
                              <form action={removeMemberAction}>
                                <input type="hidden" name="organizationId" value={context.activeOrganization.id} />
                                <input type="hidden" name="userId" value={member.user_id} />
                                <ConfirmSubmitButton
                                  message={`Remove ${member.email} from this workspace?`}
                                  className="btn btn-ghost btn-sm text-danger"
                                >
                                  Remove
                                </ConfirmSubmitButton>
                              </form>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {isOwner && !inviteResult.migrationPending && (
          <>
            <TeamInviteForm organizationId={context.activeOrganization.id} />

            <section className="panel overflow-hidden">
              <div className="panel-head">
                <h2 className="text-[13.5px] font-medium">Invitation history</h2>
                <span className="badge">
                  {inviteResult.invitations.filter((i) => i.status === "pending").length} pending
                </span>
              </div>
              {inviteResult.invitations.length === 0 ? (
                <p className="p-5 text-xs text-muted">No invitations created yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="member-table">
                    <thead>
                      <tr>
                        <th scope="col">Email</th>
                        <th scope="col">Role</th>
                        <th scope="col">Status</th>
                        <th scope="col">Expires</th>
                        <th scope="col">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inviteResult.invitations.map((invite) => (
                        <tr key={invite.id}>
                          <td data-label="Email" className="text-ink">{invite.email}</td>
                          <td data-label="Role">
                            <span className="badge">{roleLabel(invite.role)}</span>
                          </td>
                          <td data-label="Status">
                            <span className="badge">{invite.status}</span>
                          </td>
                          <td data-label="Expires" className="whitespace-nowrap text-muted">
                            {formatDate(invite.expires_at)}
                          </td>
                          <td data-label="Action">
                            {invite.status === "pending" ? (
                              <form action={revokeInvitationAction}>
                                <input
                                  type="hidden"
                                  name="organizationId"
                                  value={context.activeOrganization.id}
                                />
                                <input type="hidden" name="invitationId" value={invite.id} />
                                <ConfirmSubmitButton
                                  message={`Revoke invitation for ${invite.email}?`}
                                  className="btn btn-ghost btn-sm text-danger"
                                >
                                  Revoke
                                </ConfirmSubmitButton>
                              </form>
                            ) : (
                              <span className="text-xs text-faint">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}

        <section className="panel">
          <div className="panel-head">
            <h2 className="text-[13.5px] font-medium">Accept an invitation</h2>
          </div>
          <form action={acceptInvitationAction} className="flex flex-wrap items-end gap-3 p-5">
            <input type="hidden" name="returnTo" value="team" />
            <div className="min-w-[240px] flex-1">
              <label className="field-label" htmlFor="accept-token">
                Invitation token
              </label>
              <input
                id="accept-token"
                name="token"
                type="text"
                className="input font-mono text-xs"
                placeholder="Paste the private token shared by the workspace owner"
                required
              />
            </div>
            <SubmitButton className="btn btn-ghost btn-sm" pendingLabel="Joining…">
              Join workspace
            </SubmitButton>
          </form>
        </section>
      </div>
    </>
  );
}
