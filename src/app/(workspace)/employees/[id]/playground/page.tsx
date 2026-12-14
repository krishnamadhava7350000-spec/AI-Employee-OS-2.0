import { LeadPractice } from "@/components/chat/lead-practice";
import { canManageOrganization } from "@/lib/auth/roles";
import { revisionSchema, applyProfileRevision } from "@/lib/data/revisions";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { callRehearsalOpening } from "@/lib/brain/call-rehearsal";
import { EmployeeChat } from "@/components/chat/employee-chat";
import { PageHeader } from "@/components/workspace/page-header";
import { requireOrganizationContext } from "@/lib/auth/session";
import { getEmployee } from "@/lib/data/employees";

export const metadata: Metadata = { title: "Playground" };
export const dynamic = "force-dynamic";

export default async function PlaygroundPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ practice?: string; revision?: string }>;
}) {
  const context = await requireOrganizationContext();
  const { id } = await params;
  const current = await getEmployee(
    context.supabase,
    context.activeOrganization.id,
    id,
  );
  if (!current) notFound();
  const { practice, revision } = await searchParams;
  let employee = current;
  if (revision) {
    if (!canManageOrganization(context.role) || !/^[1-9]\d{0,8}$/.test(revision)) notFound();
    const { data } = await context.supabase.from("employee_revisions").select("revision,trial,profile")
      .eq("organization_id", current.organizationId).eq("employee_id", id).eq("revision", Number(revision)).maybeSingle();
    if (!data) notFound();
    employee = applyProfileRevision(current, revisionSchema.parse(data));
  }
  const requestedCallback = practice === "callback";
  const callDirection = requestedCallback ? "outbound" : practice === "inbound" || practice === "outbound" ? practice : undefined;
  const url = `/employees/${employee.id}/playground`;
  const scenario = (name: string) => url + "?" + new URLSearchParams({ ...(revision && { revision }), ...(name && { practice: name }) });
  const greeting = callDirection
    ? callRehearsalOpening(callDirection, employee.name, context.activeOrganization.name, requestedCallback)
    : employee.greeting;

  return (
    <>
      <PageHeader
        eyebrow="Internal test"
        title={`${employee.name} playground`}
        description="This runs the same Brain, knowledge retrieval, policy and action lifecycle as the public surface. Transcripts stay inside this workspace."
        actions={
          <div className="flex items-center gap-2">
            <span className="badge">Private</span>
            <Link href={`/employees/${employee.id}`} className="btn btn-ghost btn-sm">
              Back
            </Link>
          </div>
        }
      />

      {employee.status === "archived" ? (
        <div className="notice notice-error" role="alert">
          Archived employees cannot be tested. Reactivate is not permitted once
          archived.
        </div>
      ) : (
        <div className="max-w-[820px]">
          {revision && <p className="notice mb-3">Private preview of version {revision}. Staged profiles cannot run tools. Current knowledge permissions apply.</p>}
          <nav aria-label="Playground scenario" className="mb-3 flex flex-wrap gap-2">
            <Link href={scenario("")} aria-current={!callDirection ? "page" : undefined} className={`btn btn-sm ${!callDirection ? "btn-primary" : "btn-ghost"}`}>Chat</Link>
            <Link href={scenario("inbound")} aria-current={callDirection === "inbound" ? "page" : undefined} className={`btn btn-sm ${callDirection === "inbound" ? "btn-primary" : "btn-ghost"}`}>Incoming call practice</Link>
            <Link href={scenario("outbound")} aria-current={practice === "outbound" ? "page" : undefined} className={`btn btn-sm ${practice === "outbound" ? "btn-primary" : "btn-ghost"}`}>Sales introduction</Link>
            <Link href={scenario("callback")} aria-current={requestedCallback ? "page" : undefined} className={`btn btn-sm ${requestedCallback ? "btn-primary" : "btn-ghost"}`}>Requested callback</Link>
          </nav>
          {callDirection && <p className="notice mb-3">Private rehearsal using browser voice or text. The transcript is saved in this workspace. No phone number is dialed and no actions are run.</p>}
          {practice === "outbound" ? <LeadPractice key={revision ?? "current"}
            organization={context.activeOrganization.name} mode="internal" employeeId={employee.id}
            revision={revision ? Number(revision) : undefined} employeeName={employee.name}
            voiceProfile={employee.voiceProfile} greeting={greeting} callDirection="outbound" /> : <EmployeeChat
            key={(revision ?? "current") + (requestedCallback ? "callback" : callDirection ?? "chat")}
            revision={revision ? Number(revision) : undefined}
            requestedCallback={requestedCallback}
            callDirection={callDirection}
            mode="internal"
            employeeId={employee.id}
            employeeName={employee.name}
            voiceProfile={employee.voiceProfile}
            greeting={greeting}
          />}
        </div>
      )}
    </>
  );
}
