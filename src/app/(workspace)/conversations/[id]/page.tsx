import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/workspace/page-header";
import { requireOrganizationContext } from "@/lib/auth/session";
import {
  getConversation,
  listConversationMessages,
} from "@/lib/data/conversations";
import { formatDate } from "@/lib/format";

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
}: {
  params: Promise<{ id: string }>;
}) {
  const context = await requireOrganizationContext();
  const { id } = await params;
  const conversation = await getConversation(
    context.supabase,
    context.activeOrganization.id,
    id,
  );
  if (!conversation) notFound();

  const messages = await listConversationMessages(
    context.supabase,
    context.activeOrganization.id,
    id,
  );
  const unansweredQuestions = new Set(
    messages
      .filter((message) => message.role === "assistant" && message.metadata.knowledgeGap === true)
      .map((message) => message.metadata.questionMessageId),
  );

  return (
    <>
      <PageHeader
        eyebrow={`${conversation.channel} conversation`}
        title={conversation.employeeName}
        description={`Started ${formatDate(conversation.startedAt)}. Transcripts are append-only and scoped to this organization.`}
        actions={
          <div className="flex items-center gap-2">
            <span
              className={
                conversation.status === "handoff"
                  ? "badge badge-warn"
                  : "badge"
              }
            >
              {conversation.status}
            </span>
            <Link href="/conversations" className="btn btn-ghost btn-sm">
              Back
            </Link>
          </div>
        }
      />

      <section className="panel mx-auto max-w-[820px] overflow-hidden">
        <div className="panel-head">
          <h2 className="text-[13.5px] font-medium">Transcript</h2>
          <span className="badge">{messages.length} messages</span>
        </div>

        {messages.length === 0 ? (
          <p className="p-6 text-[12.5px] text-muted">
            No messages have been stored for this conversation yet.
          </p>
        ) : (
          <div className="chat-log" style={{ maxHeight: "none" }}>
            {messages.map((message) => {
              if (message.role === "system") {
                return (
                  <p
                    key={message.id}
                    className="py-1 text-center font-mono text-[9.5px] uppercase tracking-[0.1em] text-faint"
                  >
                    {message.content}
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
                  className={`chat-row ${
                    message.role === "user" ? "user" : "assistant"
                  }`}
                >
                  <div className="chat-bubble">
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
      </section>

      <p className="mx-auto mt-4 max-w-[820px] px-1 text-[10.5px] leading-relaxed text-faint">
        Message content is displayed only in this workspace. Audit metadata stores
        action ids and outcomes, never raw message text.
      </p>
    </>
  );
}
