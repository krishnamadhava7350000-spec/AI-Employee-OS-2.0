import { OutcomeReview } from "@/components/workspace/outcomes";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ConversationActions } from "@/components/workspace/conversation-actions";
import { ConversationReplay } from "@/components/workspace/conversation-replay";
import { buildConversationReplay } from "@/lib/conversation-replay";
import { PageHeader } from "@/components/workspace/page-header";
import { requireOrganizationContext } from "@/lib/auth/session";
import {
  getConversation,
  listConversationActions,
  listConversationMessages,
} from "@/lib/data/conversations";
import {
  CONVERSATION_CHANNELS, CONVERSATION_STATUSES, conversationQuery,
  formatConversationTime, readConversationFilters, readPage,
} from "@/lib/conversation-filters";

export const metadata: Metadata = { title: "Conversation" };
export const dynamic = "force-dynamic";

function metadataLabel(metadata: Record<string, unknown>): string | null {
  if (metadata.channel === "whatsapp") return "WhatsApp";
  if (metadata.knowledgeGap === true) return "knowledge gap";
  if (metadata.uncertain === true) return "uncertain";
  if (metadata.verified === true) return "verified action";
  if (metadata.failed === true) return "failed action";
  if (metadata.requiresConfirmation === true) return "confirmation requested";
  if (metadata.blocked === true) return "blocked input";
  return null;
}

export default async function ConversationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireOrganizationContext();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const conversation = await getConversation(
    context.supabase,
    context.activeOrganization.id,
    id,
  );
  if (!conversation) notFound();

  const search = await searchParams;
  const filters = conversationQuery(readConversationFilters(search));
  const transcriptPage = readPage(search.transcript);
  const [{ messages, hasNextPage }, actions] = await Promise.all([
    listConversationMessages(context.supabase, context.activeOrganization.id, id, transcriptPage),
    listConversationActions(context.supabase, context.activeOrganization.id, id).catch(() => null),
  ]);
  const channel = CONVERSATION_CHANNELS.find((option) => option.value === conversation.channel);
  const status = CONVERSATION_STATUSES.find((option) => option.value === conversation.status);
  function transcriptHref(page: number) {
    if (page <= 1) return `/conversations/${id}${filters}`;
    const query = new URLSearchParams(filters);
    query.set("transcript", String(page));
    return `/conversations/${id}?${query}`;
  }
  const unansweredQuestions = new Set(
    messages
      .filter((message) => message.role === "assistant" && message.metadata.knowledgeGap === true)
      .map((message) => message.metadata.questionMessageId),
  );

  return (
    <>
      <PageHeader
        eyebrow={channel?.label ?? conversation.channel}
        title={conversation.employeeName}
        description={`Started ${formatConversationTime(conversation.startedAt)} IST`}
        actions={
          <div className="flex items-center gap-2">
            <span className={status?.badge ?? "badge"}>{status?.label ?? conversation.status}</span>
            <Link href={`/conversations${filters}`} className="btn btn-ghost btn-sm">
              Back to conversations
            </Link>
          </div>
        }
      />

      <OutcomeReview context={context} id={id} notice={search.review} />
      <ConversationReplay
        key={`${id}-${transcriptPage}`}
        page={transcriptPage}
        events={buildConversationReplay(conversation, messages, actions ?? [])}
      />

      <ConversationActions actions={actions} />

      <section className="panel mx-auto max-w-[820px] overflow-hidden">
        <div className="panel-head">
          <h2 className="text-[13.5px] font-medium">Transcript</h2>
          <span className="text-sm text-muted">{messages.length} on this page</span>
        </div>

        {messages.length === 0 ? (
          <p className="p-6 text-[12.5px] text-muted">
            {transcriptPage > 1 ? "No messages on this page." : "No messages have been stored for this conversation yet."}
          </p>
        ) : (
          <div className="chat-log" style={{ maxHeight: "none" }}>
            {messages.map((message) => {
              if (message.role === "system") {
                return (
                  <p
                    key={message.id}
                    id={`message-${message.id}`}
                    className="scroll-mt-4 target:bg-raised-2 break-words py-1 text-center text-xs text-muted"
                  >
                    {message.content}
                    {message.metadata.channel === "whatsapp" && <span className="badge ml-2">WhatsApp</span>}
                  </p>
                );
              }

              const label = metadataLabel(message.metadata);
              const reference = message.metadata.reference;
              const followUpReference = message.metadata.toolName === "request_human_handoff" &&
                message.metadata.verified === true && typeof reference === "string" &&
                /^[a-f0-9]{8}$/i.test(reference) ? reference : null;

              return (
                <div
                  key={message.id}
                  id={`message-${message.id}`}
                  className={`chat-row scroll-mt-4 target:bg-raised-2 ${
                    message.role === "user" ? "user" : "assistant"
                  }`}
                >
                  <div className="chat-bubble">
                    <p className="mb-1 text-xs font-medium">
                      {message.role === "user" ? conversation.channel === "internal" ? "Tester" : "Customer"
                        : message.role === "assistant" ? conversation.employeeName : "Tool"}
                      <span aria-hidden="true"> · </span>
                      <time dateTime={message.createdAt}>{formatConversationTime(message.createdAt)} IST</time>
                    </p>
                    <p className="whitespace-pre-wrap">{message.content}</p>
                    {message.role === "user" && unansweredQuestions.has(message.id) && (
                      <span className="badge badge-warn mt-2">Needs a knowledge check</span>
                    )}
                    {message.citations.length > 0 && (
                      <p className="chat-sources">
                        Sources:{" "}
                        {message.citations
                          .map((citation) => citation.title)
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                    {followUpReference && (
                      <Link className="btn btn-ghost btn-sm mt-2" href={`/follow-ups?reference=${followUpReference}`}>
                        Open follow-up {followUpReference}
                      </Link>
                    )}
                    {label && (
                      <p className="mt-2 font-mono text-[9px] uppercase tracking-[0.1em] text-faint">
                        {label}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {(transcriptPage > 1 || hasNextPage) && (
          <nav aria-label="Transcript pages" className="flex flex-wrap items-center gap-3 border-t border-line p-4 text-sm text-muted">
            {transcriptPage > 1 && <Link href={transcriptHref(transcriptPage - 1)} className="btn btn-ghost btn-sm">Earlier messages</Link>}
            <span aria-current="page">Page {transcriptPage}</span>
            {hasNextPage && <Link href={transcriptHref(transcriptPage + 1)} className="btn btn-ghost btn-sm">Later messages</Link>}
          </nav>
        )}
      </section>
    </>
  );
}
