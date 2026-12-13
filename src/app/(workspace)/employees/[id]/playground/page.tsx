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
  searchParams: Promise<{ practice?: string }>;
}) {
  const context = await requireOrganizationContext();
  const { id } = await params;
  const employee = await getEmployee(
    context.supabase,
    context.activeOrganization.id,
    id,
  );
  if (!employee) notFound();
  const { practice } = await searchParams;
  const requestedCallback = practice === "callback";
  const callDirection = requestedCallback ? "outbound" : practice === "inbound" || practice === "outbound" ? practice : undefined;
  const url = `/employees/${employee.id}/playground`;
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
          <nav aria-label="Playground scenario" className="mb-3 flex flex-wrap gap-2">
            <Link href={url} aria-current={!callDirection ? "page" : undefined} className={`btn btn-sm ${!callDirection ? "btn-primary" : "btn-ghost"}`}>Chat</Link>
            <Link href={`${url}?practice=inbound`} aria-current={callDirection === "inbound" ? "page" : undefined} className={`btn btn-sm ${callDirection === "inbound" ? "btn-primary" : "btn-ghost"}`}>Incoming call practice</Link>
            <Link href={`${url}?practice=outbound`} aria-current={practice === "outbound" ? "page" : undefined} className={`btn btn-sm ${practice === "outbound" ? "btn-primary" : "btn-ghost"}`}>Sales introduction</Link>
            <Link href={`${url}?practice=callback`} aria-current={requestedCallback ? "page" : undefined} className={`btn btn-sm ${requestedCallback ? "btn-primary" : "btn-ghost"}`}>Requested callback</Link>
          </nav>
          {callDirection && <p className="notice mb-3">Private rehearsal using browser voice or text. The transcript is saved in this workspace. No phone number is dialed and no actions are run.</p>}
          <EmployeeChat
            key={requestedCallback ? "callback" : callDirection ?? "chat"}
            requestedCallback={requestedCallback}
            callDirection={callDirection}
            mode="internal"
            employeeId={employee.id}
            employeeName={employee.name}
            voiceProfile={employee.voiceProfile}
            greeting={greeting}
          />
        </div>
      )}
    </>
  );
}
