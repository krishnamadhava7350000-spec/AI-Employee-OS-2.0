import Link from "next/link";
import type { Metadata } from "next";
import { PageHeader } from "@/components/workspace/page-header";
import { requireOrganizationContext } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";

import { canManageOrganization } from "@/lib/auth/roles";
import { exotelConfig } from "@/lib/phone/exotel";
import { importCall } from "./actions";

const audioStates: Record<string, string> = {
  starting: "Starting audio",
  requested: "Audio stream requested",
  unconfirmed: "Audio start unconfirmed",
  rejected: "Audio start rejected",
};

export const metadata: Metadata = { title: "Calls" };

export default async function CallsPage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  const { result } = await searchParams;
  const { supabase, activeOrganization, role } = await requireOrganizationContext();
  const { data, error } = await supabase.from("phone_calls")
    .select("*, employee:ai_employees(name)")
    .eq("organization_id", activeOrganization.id)
    .order("occurred_at", { ascending: false })
    .order("id").limit(50);
  const missingTable = error?.code === "PGRST205" || error?.code === "42P01";

  return (
    <>
      <PageHeader title="Calls" description="The 50 most recent phone calls handled by your employees." />
      {canManageOrganization(role) && exotelConfig()?.organizationId === activeOrganization.id && !error && (
        <form action={importCall} className="panel mb-4 flex flex-wrap items-end gap-3 p-4">
          <label className="flex-1"><span className="field-label">Exotel call ID</span>
            <input className="input mt-1" name="sid" required pattern="[0-9A-Fa-f]{32}" maxLength={32} />
          </label>
          <button className="btn btn-primary" type="submit">Import call details</button>
        </form>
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
        <p className="panel p-6 text-muted">Call history will appear here when your phone provider reports its first call.</p>
      ) : (
        <section className="panel overflow-x-auto">
          <table className="member-table">
            <thead><tr>{["Employee", "Direction", "Status", "Last event", "Duration", "Transcript"].map((title) => <th scope="col" key={title}>{title}</th>)}</tr></thead>
            <tbody>{data.map((call) => {
              const employee = Array.isArray(call.employee) ? call.employee[0] : call.employee;
              return (
                <tr key={call.id}>
                  <td>{employee?.name ?? "Employee"}</td>
                  <td>{call.direction === "inbound" ? "Incoming" : "Outgoing"}</td>
                  <td>
                    {String(call.status).replaceAll("_", " ")}
                    {call.audio_start_state && <small className="block text-muted">{audioStates[call.audio_start_state]}</small>}
                  </td>
                  <td>{formatDate(call.occurred_at)}</td>
                  <td>{call.duration_seconds == null ? "—" : `${call.duration_seconds}s`}</td>
                  <td>{call.conversation_id ? <Link href={`/conversations/${call.conversation_id}`}>View transcript</Link> : "—"}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </section>
      )}
    </>
  );
}
