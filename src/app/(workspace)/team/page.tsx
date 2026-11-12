import type { Metadata } from "next";
import { PageHeader } from "@/components/workspace/page-header";
import { roleLabel } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { listOrganizationMembers } from "@/lib/data/orgs";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Team" };
export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const context = await requireOrganizationContext();
  const members = await listOrganizationMembers(
    context.supabase,
    context.activeOrganization.id,
  );

  return (
    <>
      <PageHeader
        eyebrow="Access"
        title="Team"
        description="Members of the active organization only. The directory RPC returns zero rows to anyone outside this tenant."
        actions={
          <span className="badge">
            {members.length} {members.length === 1 ? "member" : "members"}
          </span>
        }
      />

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
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.user_id}>
                  <td>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-ink">
                        {member.email || "Email unavailable"}
                      </span>
                      {member.user_id === context.user.id && (
                        <span className="badge">You</span>
                      )}
                    </div>
                  </td>
                  <td>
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
                  <td className="whitespace-nowrap text-muted">
                    {formatDate(member.joined_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="notice mt-4">
        <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.12em] text-faint">
          Scope
        </span>
        <span>
          Invitations and role management are not part of the current build.
          Membership creation, owner assignment and this read-only directory are
          enforced by the database; roles remain stable until an invitation flow
          is approved.
        </span>
      </div>
    </>
  );
}
