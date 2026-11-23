import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { PageHeader } from "@/components/workspace/page-header";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { FOLLOW_UP_LABELS, FOLLOW_UP_STATUSES, listFollowUps } from "@/lib/data/follow-ups";
import { listOrganizationMembers } from "@/lib/data/orgs";
import { formatDate } from "@/lib/format";
import { updateFollowUpAction } from "./actions";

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

      <form action="/follow-ups" className="panel mb-5 flex flex-wrap items-end gap-3 p-4">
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
        <button type="submit" className="btn btn-primary">Search</button>
        <Link className="btn btn-ghost" href="/follow-ups">Clear</Link>
      </form>

      {params.saved === "1" && <p className="notice mb-4" role="status">Follow-up updated.</p>}
      {typeof params.error === "string" && <p className="notice notice-error mb-4" role="alert">{params.error.slice(0, 220)}</p>}
      {invalidReference ? (
        <p className="notice notice-error" role="alert">Enter the eight-character reference shown in the chat.</p>
      ) : requests.length === 0 ? (
        <p className="panel p-6 text-muted">No follow-up requests found.</p>
      ) : (
        <ul className="space-y-3">
          {requests.map((request) => {
            const code = request.id.slice(0, 8);
            return (
              <li key={request.id} className="panel p-4 sm:p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-medium">Reference <span className="font-mono">{code}</span></h2>
                  <span className="badge">{FOLLOW_UP_LABELS[request.status]}</span>
                  {request.conversations && (
                    <span className="badge">{request.conversations.channel === "internal" ? "Playground" : "Web"}</span>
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
