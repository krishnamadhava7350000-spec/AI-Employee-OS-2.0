import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { SubmitButton } from "@/components/submit-button";
import { whatsappNumber, whatsappSendingSettings } from "@/lib/whatsapp/meta";
import { PageHeader } from "@/components/workspace/page-header";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { FOLLOW_UP_LABELS, FOLLOW_UP_STATUSES, listFollowUps } from "@/lib/data/follow-ups";
import { listOrganizationMembers } from "@/lib/data/orgs";
import { formatDate } from "@/lib/format";
import { sendWhatsAppFollowUpAction, updateFollowUpAction } from "./actions";

const sendMessages = {
  unavailable: "WhatsApp sending is unavailable.",
  ineligible: "This follow-up has already been submitted or is ineligible for WhatsApp.",
  uncertain: "Meta may have accepted the message. Check its status before contacting the customer again.",
  rejected: "Meta rejected the message.",
  accepted: "Meta accepted the message. Delivery has not been verified.",
};

const sendLabels: Record<string, string> = {
  sending: "Send reserved",
  accepted: "Accepted by Meta",
  rejected: "Rejected by Meta",
  uncertain: "Send outcome uncertain",
};

export const metadata: Metadata = { title: "Follow-ups" };
export const dynamic = "force-dynamic";

export default async function FollowUpsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireOrganizationContext();
  const params = await searchParams;
  const reference = typeof params.reference === "string" ? params.reference.trim().toLowerCase() : "";
  const invalidReference = Boolean(reference) && !/^[a-f0-9]{8}$/.test(reference);
  const status = z.enum(FOLLOW_UP_STATUSES).safeParse(params.status).data;
  const page = z.coerce.number().int().min(1).max(10_000).safeParse(params.page).data ?? 1;
  const organizationId = context.activeOrganization.id;
  const canManage = canManageOrganization(context.role);

  const [{ requests, hasMore }, members] = await Promise.all([
    invalidReference
      ? { requests: [], hasMore: false }
      : listFollowUps(context.supabase, organizationId, { reference, status, page }),
    listOrganizationMembers(context.supabase, organizationId),
  ]);
  const whatsapp = canManage ? whatsappSendingSettings() : undefined;
  const canSendWhatsApp = whatsapp?.organization === organizationId;
  const attempts = canSendWhatsApp && requests.length
    ? await context.supabase.from("whatsapp_followups").select("handoff_id,state")
      .eq("organization_id", organizationId).in("handoff_id", requests.map((request) => request.id))
    : undefined;
  const whatsappStates = new Map(attempts?.data?.map((row) => [row.handoff_id, row.state]));
  const namesById = new Map(members.map((member) => [member.user_id, member.email]));

  const pageLink = (next: number) => {
    const query = new URLSearchParams({ page: String(next) });
    if (reference) query.set("reference", reference);
    if (status) query.set("status", status);
    return `/follow-ups?${query}`;
  };

  return (
    <>
      <PageHeader title="Follow-ups" description="Review confirmed customer requests and see who’s handling them." />

      <form action="/follow-ups" className="filter-bar panel mb-5 flex flex-wrap items-end gap-3 p-4">
        <label className="block min-w-40 flex-1">
          <span className="field-label">Reference code</span>
          <input className="input mt-1" name="reference" defaultValue={reference} maxLength={8} />
        </label>
        <label className="block min-w-40 flex-1">
          <span className="field-label">Status</span>
          <select className="input mt-1" name="status" defaultValue={status ?? ""}>
            <option value="">All statuses</option>
            {FOLLOW_UP_STATUSES.map((value) => (
              <option key={value} value={value}>{FOLLOW_UP_LABELS[value]}</option>
            ))}
          </select>
        </label>
        <div className="flex gap-2">
          <button type="submit" className="btn btn-primary">Search</button>
          <Link className="btn btn-ghost" href="/follow-ups">Clear</Link>
        </div>
      </form>

      {params.saved === "1" && <p className="notice mb-4" role="status">Follow-up updated.</p>}
      {typeof params.error === "string" && <p className="notice notice-error mb-4" role="alert">{params.error.slice(0, 220)}</p>}
      {typeof params.whatsapp === "string" && Object.hasOwn(sendMessages, params.whatsapp) && (
        <p className="notice mb-4" role="status">{sendMessages[params.whatsapp as keyof typeof sendMessages]}</p>
      )}
      {attempts?.error && <p className="notice mb-4" role="alert">WhatsApp follow-up history is unavailable.</p>}
      {invalidReference ? (
        <p className="notice notice-error" role="alert">Enter the eight-character reference shown in the chat.</p>
      ) : requests.length === 0 ? (
        <p className="panel p-6 text-muted">No follow-up requests found.</p>
      ) : (
        <ul className="space-y-3">
          {requests.map((request) => {
            const code = request.id.slice(0, 8);
            const whatsappState = whatsappStates.get(request.id);
            const knownNumber = request.contact ? whatsappNumber(request.contact) : undefined;
            return (
              <li key={request.id} className="panel p-4 sm:p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-medium">Reference <span className="font-mono">{code}</span></h2>
                  <span className="badge">{FOLLOW_UP_LABELS[request.status]}</span>
                  {request.conversations && (
                    <span className="badge">{request.conversations.channel === "internal" ? "Playground" : request.conversations.channel === "phone" ? "Phone" : "Web"}</span>
                  )}
                  <time dateTime={request.created_at} className="text-xs text-muted">{formatDate(request.created_at)}</time>
                </div>
                <p className="mt-3 whitespace-pre-wrap break-words text-sm">{request.reason}</p>
                {request.contact && <p className="mt-1 break-words text-xs text-muted">Customer contact {request.contact}</p>}
                <Link className="btn btn-ghost btn-sm mt-3" href={`/conversations/${request.conversation_id}`}>View conversation</Link>
                {canManage ? (
                  <form action={updateFollowUpAction} className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
                    <input type="hidden" name="id" value={request.id} />
                    <input type="hidden" name="updatedAt" value={request.updated_at} />
                    <label className="block min-w-40 flex-1">
                      <span className="field-label">Assign to</span>
                      <select name="assignedTo" className="input mt-1" defaultValue={request.assigned_to ?? ""}>
                        <option value="">Unassigned</option>
                        {members.map((member) => <option key={member.user_id} value={member.user_id}>{member.email}</option>)}
                      </select>
                    </label>
                    <label className="block min-w-40 flex-1">
                      <span className="field-label">Request status</span>
                      <select name="status" className="input mt-1" defaultValue={request.status}>
                        {FOLLOW_UP_STATUSES.map((value) => <option key={value} value={value}>{FOLLOW_UP_LABELS[value]}</option>)}
                      </select>
                    </label>
                    <button type="submit" className="btn btn-primary btn-sm">Save</button>
                  </form>
                ) : (
                  <p className="mt-3 text-xs text-muted">{namesById.get(request.assigned_to ?? "") ?? "Unassigned"}</p>
                )}
                {whatsappState && <p className="mt-3 text-sm text-muted">WhatsApp · {sendLabels[whatsappState]}</p>}
                {canSendWhatsApp && !attempts?.error && !whatsappState &&
                    request.status !== "closed" && Boolean(request.conversations) && request.conversations?.channel !== "internal" && (
                  <details className="mt-4 border-t border-line pt-4">
                    <summary className="cursor-pointer text-sm font-medium">Send WhatsApp follow-up</summary>
                    <form action={sendWhatsAppFollowUpAction} className="mt-3 grid max-w-sm gap-3">
                      <input type="hidden" name="id" value={request.id} />
                      <p className="text-xs text-muted">Approved template · {whatsapp?.template} ({whatsapp?.language})</p>
                      <label>
                        <span className="field-label">WhatsApp number</span>
                        <input className="input mt-1" name="recipient" type="tel" placeholder="+91"
                          defaultValue={knownNumber ? "+" + knownNumber : undefined} maxLength={32} required />
                      </label>
                      <label className="flex items-start gap-2 text-sm">
                        <input className="mt-1" type="checkbox" name="optIn" value="yes" required />
                        The customer agreed to receive this follow-up on WhatsApp.
                      </label>
                      <SubmitButton className="btn btn-primary btn-sm justify-self-start" pendingLabel="Sending…">Send follow-up</SubmitButton>
                    </form>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!invalidReference && (page > 1 || hasMore) && (
        <nav aria-label="Follow-up pages" className="mt-4 flex gap-2">
          {page > 1 && <Link className="btn btn-ghost btn-sm" href={pageLink(page - 1)}>Previous</Link>}
          {hasMore && <Link className="btn btn-ghost btn-sm" href={pageLink(page + 1)}>Next</Link>}
        </nav>
      )}
    </>
  );
}
