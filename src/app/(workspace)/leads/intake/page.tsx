import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { PageHeader } from "@/components/workspace/page-header";
import { PageLinks } from "@/components/workspace/page-links";
import { SubmitButton } from "@/components/submit-button";
import { listEmployees } from "@/lib/data/employees";
import { pageNumber, PAGE_SIZE } from "@/lib/data/pages";
import { IntakeCredentials } from "./credentials";
import { markReviewed } from "./actions";

export const metadata: Metadata = { title: "Lead intake" };

export default async function LeadIntake({
  searchParams,
}: {
  searchParams: Promise<{ result?: string; page?: string }>;
}) {
  const {
    role,
    supabase,
    activeOrganization: { id: org },
  } = await requireOrganizationContext();
  if (!canManageOrganization(role)) redirect("/leads");
  const params = await searchParams;
  const page = pageNumber(params.page);
  const [all, tasks] = await Promise.all([
    listEmployees(supabase, org),
    supabase
      .from("intake_tasks")
      .select("id,source,course,employee_id,lead_id,campaign_leads(name)", { count: "exact" })
      .eq("organization_id", org)
      .eq("status", "pending")
      .order("created_at")
      .order("id")
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
  ]);
  const employees = all
    .filter((e) => e.status === "active" || e.status === "draft")
    .map(({ id, name }) => ({ id, name }));
  if (tasks.error) throw Error("Unable to load review tasks");
  return (
    <>
      <PageHeader
        eyebrow="Leads"
        title="Lead intake"
        description="Connect a server-side form or CRM. Each new lead goes to a manager for review. Intake cannot grant consent or start calls."
        actions={
          <Link href="/leads" className="btn btn-ghost btn-sm">
            Back to leads
          </Link>
        }
      />
      {params.result && (
        <p className="notice mb-4" role="status">
          {params.result === "reviewed"
            ? "Review complete. No message or call was sent."
            : "Refresh the queue and check the task status."}
        </p>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[2fr_3fr]">
        <section className="panel min-w-0 space-y-4 p-5">
          <h2 className="font-semibold">Connect a source</h2>
          <IntakeCredentials key={org} employees={employees} org={org} />
          <details className="text-sm">
            <summary className="cursor-pointer">Request format</summary>
            <p className="my-2">
              Use a Bearer token and POST JSON to this path on your site. Use a unique eventId per request and
              reuse it for retries.
            </p>
            <code className="block break-all text-xs">
              {JSON.stringify({
                source: "form",
                eventId: "example_1",
                name: "Example",
                phone: "+91XXXXXXXXXX",
                course: "Design",
              })}
            </code>
            <p className="my-2">
              For status, send an authenticated GET to the same path with ?reference= followed by the returned
              reference. Never put the key in a URL or a browser form.
            </p>
            <p>
              120 requests per minute per workspace. Up to 1,000 new tasks per employee per India calendar
              day. Repeat contacts within five minutes share a review.
            </p>
          </details>
        </section>
        <section className="panel min-w-0">
          <div className="panel-head">
            <h2 className="font-medium">Pending reviews</h2>
            <span className="badge">{tasks.count}</span>
          </div>
          {!tasks.data.length && <p className="p-4 text-sm text-muted">No reviews on this page.</p>}
          {tasks.data.map((task) => {
            const lead = Array.isArray(task.campaign_leads) ? task.campaign_leads[0] : task.campaign_leads;
            return (
              <form key={task.id} action={markReviewed} className="space-y-2 border-t border-line p-4">
                <input type="hidden" name="org" value={org} />
                <input type="hidden" name="task" value={task.id} />
                <p className="break-words font-medium">
                  {lead?.name} · {task.course || "General enquiry"}
                </p>
                <p className="text-xs text-muted">
                  {task.source} · {all.find((e) => e.id === task.employee_id)?.name}
                </p>
                <SubmitButton className="btn btn-ghost btn-sm">Mark reviewed</SubmitButton>
              </form>
            );
          })}
          <div className="px-4">
            <PageLinks path="/leads/intake" page={page} total={tasks.count ?? 0} />
          </div>
        </section>
      </div>
    </>
  );
}
