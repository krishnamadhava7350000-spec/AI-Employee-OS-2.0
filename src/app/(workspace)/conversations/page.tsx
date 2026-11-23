import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/workspace/page-header";
import { requireOrganizationContext } from "@/lib/auth/session";
import { listConversations } from "@/lib/data/conversations";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Conversations" };
export const dynamic = "force-dynamic";

function statusClass(status: string): string {
  if (status === "handoff") return "badge badge-warn";
  if (status === "open") return "badge badge-accent";
  return "badge";
}

export default async function ConversationsPage() {
  const context = await requireOrganizationContext();
  const conversations = await listConversations(
    context.supabase,
    context.activeOrganization.id,
    50,
  );

  return (
    <>
      <PageHeader
        eyebrow="Transcripts"
        title="Conversations"
        description="Every message is written by the Brain. Customer sessions never receive internal organization authority."
        actions={<span className="badge">{conversations.length} recent</span>}
      />

      {conversations.length === 0 ? (
        <section className="panel p-8 text-center">
          <span className="badge">No conversations</span>
          <h2 className="mt-4 text-[20px] font-medium tracking-[-0.02em]">
            Transcripts will appear here
          </h2>
          <p className="mx-auto mt-2 max-w-[440px] text-[12.5px] leading-relaxed text-muted">
            Open an employee&apos;s playground or share a public chat link. Both
            routes write to the same transcript and audit trail.
          </p>
          <Link href="/employees" className="btn btn-ghost btn-sm mt-5">
            Open employees
          </Link>
        </section>
      ) : (
        <section className="panel overflow-hidden">
          <div className="panel-head">
            <h2 className="text-[13.5px] font-medium">Recent</h2>
            <span className="badge">Newest first</span>
          </div>
          <div className="overflow-x-auto">
            <table className="member-table">
              <thead>
                <tr>
                  <th scope="col">Employee</th>
                  <th scope="col">Channel</th>
                  <th scope="col">Status</th>
                  <th scope="col">Started</th>
                  <th scope="col">Last message</th>
                </tr>
              </thead>
              <tbody>
                {conversations.map((conversation) => (
                  <tr key={conversation.id}>
                    <td>
                      <Link
                        href={`/conversations/${conversation.id}`}
                        className="text-[12.5px] font-medium hover:text-accent"
                      >
                        {conversation.employeeName}
                      </Link>
                    </td>
                    <td>
                      <span className="badge">{conversation.channel}</span>
                    </td>
                    <td>
                      <span className={statusClass(conversation.status)}>
                        {conversation.status}
                      </span>
                      {conversation.hasKnowledgeGap && (
                        <span className="badge badge-warn ml-2">Knowledge gap</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap text-[11px] text-muted">
                      {formatDate(conversation.startedAt)}
                    </td>
                    <td className="whitespace-nowrap text-[11px] text-muted">
                      {formatDate(conversation.lastMessageAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
