import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/workspace/page-header";
import { requireOrganizationContext } from "@/lib/auth/session";
import {
  CONVERSATION_CHANNELS, CONVERSATION_STATUSES, conversationQuery, formatConversationTime, readConversationFilters,
} from "@/lib/conversation-filters";
import { listConversationPage } from "@/lib/data/conversations";

export const metadata: Metadata = { title: "Conversations" };
export const dynamic = "force-dynamic";

export default async function ConversationsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireOrganizationContext();
  const filters = readConversationFilters(await searchParams);
  const { conversations, hasNextPage } = await listConversationPage(
    context.supabase, context.activeOrganization.id, filters,
  );
  const filtered = Boolean(filters.channel || filters.status || filters.knowledgeGap);

  return (
    <>
      <PageHeader title="Conversations"
        description="Find a transcript, review a handoff, or see where an employee needed more knowledge." />

      <form key={conversationQuery(filters, 1)} method="get" action="/conversations" aria-label="Filter conversations"
        className="workspace-feature filter-bar mb-5 grid gap-3 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end">
        <div className="min-w-0"><label className="field-label" htmlFor="conversation-channel">Channel</label>
          <select id="conversation-channel" name="channel" className="input" defaultValue={filters.channel ?? ""}>
            <option value="">All channels</option>
            {CONVERSATION_CHANNELS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="min-w-0"><label className="field-label" htmlFor="conversation-status">Status</label>
          <select id="conversation-status" name="status" className="input" defaultValue={filters.status ?? ""}>
            <option value="">All statuses</option>
            {CONVERSATION_STATUSES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="min-w-0"><label className="field-label" htmlFor="conversation-review">Review</label>
          <select id="conversation-review" name="review" className="input" defaultValue={filters.knowledgeGap ? "knowledge-gap" : ""}>
            <option value="">All conversations</option>
            <option value="knowledge-gap">Knowledge gaps</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn btn-primary" type="submit">Apply filters</button>
          {filtered && <Link href="/conversations" className="btn btn-ghost btn-sm">Clear</Link>}
        </div>
      </form>

      {conversations.length > 0 ? (
        <ul aria-label="Conversations, newest first" className="panel divide-y divide-line">
          {conversations.map((conversation) => {
            const channel = CONVERSATION_CHANNELS.find((item) => item.value === conversation.channel);
            const status = CONVERSATION_STATUSES.find((item) => item.value === conversation.status);
            return (
              <li key={conversation.id}>
                <Link href={`/conversations/${conversation.id}${conversationQuery(filters)}`}
                  className="group grid min-w-0 gap-3 rounded-xl p-4 hover:bg-raised-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5">
                  <div className="min-w-0">
                    <h2 className="break-words font-semibold group-hover:text-accent">{conversation.employeeName}</h2>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <span className="badge">{channel?.label ?? conversation.channel}</span>
                      <span className={status?.badge ?? "badge"}>{status?.label ?? conversation.status}</span>
                      {conversation.hasWhatsAppActivity && <span className="badge">WhatsApp activity</span>}
                      {conversation.hasKnowledgeGap && <span className="badge badge-warn">Knowledge gap</span>}
                    </div>
                  </div>
                  <div className="text-sm text-muted sm:text-right">
                    <time dateTime={conversation.lastMessageAt}>{formatConversationTime(conversation.lastMessageAt)} IST</time>
                    <span className="mt-1 block font-medium text-accent">View transcript <span aria-hidden="true">↗</span></span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <section className="panel p-6 sm:p-8">
          <h2 className="font-semibold">{filtered || filters.page > 1 ? "No matching conversations" : "No conversations yet"}</h2>
          <p className="mt-2 text-sm text-muted">
            {filtered || filters.page > 1 ? "Try a different filter or return to the first page."
              : "Transcripts appear here after someone chats with an employee or completes a phone conversation."}
          </p>
          <Link href={filtered || filters.page > 1 ? "/conversations" : "/employees"} className="btn btn-ghost btn-sm mt-4">
            {filtered || filters.page > 1 ? "Show all conversations" : "Open employees"}
          </Link>
        </section>
      )}

      {(filters.page > 1 || hasNextPage) && (
        <nav aria-label="Conversation pages" className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted">
          {filters.page > 1 && <Link className="btn btn-ghost btn-sm" href={`/conversations${conversationQuery(filters, filters.page - 1)}`}>Previous</Link>}
          <span aria-current="page">Page {filters.page}</span>
          {hasNextPage && <Link className="btn btn-ghost btn-sm" href={`/conversations${conversationQuery(filters, filters.page + 1)}`}>Next</Link>}
        </nav>
      )}
    </>
  );
}
