import { PageLinks } from "@/components/workspace/page-links";
import { CallExport } from "@/components/workspace/call-export";
import { CALL_STATES } from "@/lib/call-report";
import { PAGE_SIZE, pageNumber } from "@/lib/data/pages";
import { randomUUID } from "node:crypto";
import { outboundDialEnabled } from "@/lib/phone/outbound";
import Link from "next/link";
import type { Metadata } from "next";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/workspace/page-header";
import { requireOrganizationContext } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";

import { canManageOrganization } from "@/lib/auth/roles";
import { exotelConfig } from "@/lib/phone/exotel";
import { importCall, requestCallback } from "./actions";

const audioStates: Record<string, string> = {
  starting: "Starting audio",
  requested: "Audio stream requested",
  unconfirmed: "Audio start unconfirmed",
  rejected: "Audio start rejected",
};

function ringTiming(a: {created_at: string; screened_at: string | null; first_ring_at: string | null}) {
  if (!a.first_ring_at) return "Ring unconfirmed";
  if (!a.screened_at) return "Ring reported without dispatch time";
  const preflight = Date.parse(a.screened_at) - Date.parse(a.created_at);
  const carrier = Date.parse(a.first_ring_at) - Date.parse(a.screened_at);
  if (!(preflight >= 0 && carrier >= 0)) return "Ring reported with inconsistent clocks";
  return `Reservation to ring ${preflight + carrier} ms · checks ${preflight} ms · dispatch to ring ${carrier} ms`;
}

const callbackMessages = {
  accepted: "Carrier accepted the callback. Watch call history for the result.",
  unavailable: "Callback dispatch is unavailable.",
  invalid: "Enter an Indian mobile number and confirm the customer requested the call.",
  rejected: "The carrier rejected the callback.",
  uncertain: "The carrier may have placed the call. Check the latest attempts before trying again.",
  suppressed: "This contact opted out. The callback was cancelled before dialing.",
  duplicate: "This request was already received, or the employee is unavailable.",
};

export const metadata: Metadata = { title: "Calls" };

export default async function CallsPage({ searchParams }: {
  searchParams: Promise<{ result?: string; callback?: string; status?: string; page?: string }>;
}) {
  const params = await searchParams;
  const { result, callback } = params;
  const page = pageNumber(params.page);
  const status = CALL_STATES.find((name) => name === params.status);
  const { supabase, activeOrganization, role } = await requireOrganizationContext();
  const query = supabase.from("phone_calls")
    .select("id, direction, status, occurred_at, duration_seconds, audio_start_state, conversation_id, hangup_requested, hangup_outcome, employee:ai_employees(name)", { count: "exact" })
    .eq("organization_id", activeOrganization.id);
  if (status) query.eq("status", status);
  const { data, count, error } = await query.order("occurred_at", { ascending: false })
    .order("id").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  const rows = (data ?? []).map((call) => {
    const employee = Array.isArray(call.employee) ? call.employee[0] : call.employee;
    return {
      id: call.id, employee: employee?.name ?? "Employee", direction: call.direction,
      status: call.status, event: new Date(call.occurred_at).toISOString(), seconds: call.duration_seconds,
      hangup: call.hangup_requested ? call.hangup_outcome ?? "unconfirmed" : "",
    };
  });
  const missingTable = error?.code === "PGRST205" || error?.code === "42P01";

  const mayDial = canManageOrganization(role) && outboundDialEnabled()?.organization === activeOrganization.id;
  const attempts = mayDial ? await supabase.from("phone_outbound_attempts")
    .select("id,state,created_at,suppressed_at,screened_at,first_ring_at").eq("organization_id", activeOrganization.id)
    .order("created_at", { ascending: false }).limit(5) : undefined;

  return (
    <>
      <PageHeader title="Calls" description="Review call outcomes and transcripts, with 50 calls per page."
        actions={<>
          {role === "owner" && <Link className="btn btn-primary btn-sm" href="/calls/studio">Test call studio</Link>}
          {canManageOrganization(role) && rows.length > 0 && <CallExport rows={rows} page={page} />}
        </>} />
      <form method="get" action="/calls" className="filter-bar panel mb-4 grid gap-2 p-4">
        <div className="filter-head">
          <label className="field-label" htmlFor="call-status">Call status</label>
          <span className="text-xs text-muted" role="status">{count ?? 0} matching calls</span>
        </div>
        <div className="flex flex-wrap gap-3">
          <select id="call-status" name="status" className="input min-w-[12rem] flex-1" key={status ?? ""} defaultValue={status ?? ""}>
            <option value="">All statuses</option>
            {CALL_STATES.map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}
          </select>
          <button className="btn btn-ghost" type="submit">Filter calls</button>
        </div>
      </form>
      <PageLinks path="/calls" page={page} total={count ?? 0} query={status ? "&status=" + status : ""} />
      {canManageOrganization(role) && exotelConfig()?.organizationId === activeOrganization.id && !error && (
        <form action={importCall} className="panel mb-4 flex flex-wrap items-end gap-3 p-4">
          <label className="flex-1"><span className="field-label">Exotel call ID</span>
            <input className="input mt-1" name="sid" required pattern="[0-9A-Fa-f]{32}" maxLength={32} />
          </label>
          <button className="btn btn-primary" type="submit">Import call details</button>
        </form>
      )}
      {mayDial && attempts && !attempts.error && (
        <section className="panel mb-4 p-4">
          <h2 className="mb-3 font-medium">Requested callback</h2>
          <form action={requestCallback} className="grid max-w-sm gap-3">
            <input type="hidden" name="attempt" value={randomUUID()} />
            <label>
              <span className="field-label">Indian mobile number</span>
              <input className="input mt-1" name="phone" type="tel" autoComplete="off" maxLength={32} required />
            </label>
            <label className="flex items-start gap-2">
              <input className="mt-1" type="checkbox" name="confirmed" value="yes" required />
              The customer requested this callback.
            </label>
            <SubmitButton className="btn btn-primary justify-self-start" pendingLabel="Requesting callback…">
              Place callback
            </SubmitButton>
          </form>
          {!!attempts.data?.length && (
            <ul className="mt-4 grid gap-1 text-sm" aria-label="Recent outbound attempts">
              {attempts.data.map((attempt) => (
                <li key={attempt.id}>{formatDate(attempt.created_at)} · {attempt.suppressed_at ? "Cancelled after opt-out" : attempt.state}{attempt.state === "accepted" && <> · {ringTiming(attempt)}</>}</li>
              ))}
            </ul>
          )}
        </section>
      )}
      {attempts?.error && <p className="notice mb-4" role="alert">Callback history is unavailable.</p>}
      {callback && Object.hasOwn(callbackMessages, callback) && (
        <p className="notice mb-4" role="status">{callbackMessages[callback as keyof typeof callbackMessages]}</p>
      )}
      {result === "synced" && <p className="notice mb-4" role="status">Call details imported.</p>}
      {result === "invalid" && <p className="notice mb-4" role="alert">Enter a 32-character Exotel call ID.</p>}
      {(result === "failed" || result === "unavailable") && (
        <p className="notice mb-4" role="alert">Import unavailable. Check the workspace’s Exotel line and call ID.</p>
      )}
      {error ? (
        <p className="notice" role="alert">{missingTable
          ? "Apply the phone calls migration to enable call history."
          : "Call history could not be loaded. Refresh to try again."}</p>
      ) : !data?.length ? (
        <div className="panel p-6">
          <p className="text-muted">No calls match this view.</p>
          <p className="mt-2 text-sm text-muted">
            Live calls appear here after you connect an approved carrier line
            or import call details. To practise with a fake caller, open the
            Test call studio. To practise an incoming call, open an
            employee&rsquo;s Playground.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {role === "owner" && (
              <Link className="btn btn-primary btn-sm" href="/calls/studio">Open Test call studio</Link>
            )}
            <Link className="btn btn-ghost btn-sm" href="/employees">Open employees</Link>
          </div>
        </div>
      ) : (
        <section className="panel overflow-x-auto">
          <table className="member-table">
            <thead><tr>{["Employee", "Direction", "Status", "Last event", "Duration", "Transcript"].map((title) => <th scope="col" key={title}>{title}</th>)}</tr></thead>
            <tbody>{data.map((call, index) => {
              const summary = rows[index]!;
              return (
                <tr key={call.id}>
                  <td data-label="Employee"><details>
                    <summary className="cursor-pointer">{summary.employee}</summary>
                    <p className="mt-2 text-xs text-muted">Call ID {summary.id}</p>
                    <time className="text-xs" dateTime={summary.event}>{summary.event}</time>
                  </details></td>
                  <td data-label="Direction">{call.direction === "inbound" ? "Incoming" : "Outgoing"}</td>
                  <td data-label="Status">
                    {String(call.status).replaceAll("_", " ")}
                    {summary.hangup && <small className="block text-muted">Hangup request · {summary.hangup}</small>}
                    {call.audio_start_state && <small className="block text-muted">{audioStates[call.audio_start_state]}</small>}
                  </td>
                  <td data-label="Last event">{formatDate(call.occurred_at)}</td>
                  <td data-label="Duration">{call.duration_seconds == null ? "—" : `${call.duration_seconds}s`}</td>
                  <td data-label="Transcript">{call.conversation_id ? <Link href={`/conversations/${call.conversation_id}`}>View transcript</Link> : "—"}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </section>
      )}
    </>
  );
}
