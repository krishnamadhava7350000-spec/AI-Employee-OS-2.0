import type { Metadata } from "next";
import { PageHeader } from "@/components/workspace/page-header";
import { requireOrganizationContext } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Calls" };

export default async function CallsPage() {
  const { supabase, activeOrganization } = await requireOrganizationContext();
  const { data, error } = await supabase.from("phone_calls")
    .select("id, direction, status, occurred_at, duration_seconds, employee:ai_employees(name)")
    .eq("organization_id", activeOrganization.id)
    .order("occurred_at", { ascending: false })
    .order("id").limit(50);
  const missingTable = error?.code === "PGRST205" || error?.code === "42P01";

  return (
    <>
      <PageHeader title="Calls" description="The 50 most recent phone calls handled by your employees." />
      {error ? (
        <p className="notice" role="alert">{missingTable
          ? "Apply the phone calls migration to enable call history."
          : "Call history could not be loaded. Refresh to try again."}</p>
      ) : !data?.length ? (
        <p className="panel p-6 text-muted">Call history will appear here when your phone provider reports its first call.</p>
      ) : (
        <section className="panel overflow-x-auto">
          <table className="member-table">
            <thead><tr>{["Employee", "Direction", "Status", "Last event", "Duration"].map((title) => <th scope="col" key={title}>{title}</th>)}</tr></thead>
            <tbody>{data.map((call) => {
              const employee = Array.isArray(call.employee) ? call.employee[0] : call.employee;
              return (
                <tr key={call.id}>
                  <td>{employee?.name ?? "Employee"}</td>
                  <td>{call.direction === "inbound" ? "Incoming" : "Outgoing"}</td>
                  <td>{String(call.status).replaceAll("_", " ")}</td>
                  <td>{formatDate(call.occurred_at)}</td>
                  <td>{call.duration_seconds == null ? "—" : `${call.duration_seconds}s`}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </section>
      )}
    </>
  );
}
