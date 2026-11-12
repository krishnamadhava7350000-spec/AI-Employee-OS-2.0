import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmployeeChat } from "@/components/chat/employee-chat";
import { PageHeader } from "@/components/workspace/page-header";
import { requireOrganizationContext } from "@/lib/auth/session";
import { getEmployee } from "@/lib/data/employees";

export const metadata: Metadata = { title: "Playground" };
export const dynamic = "force-dynamic";

export default async function PlaygroundPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const context = await requireOrganizationContext();
  const { id } = await params;
  const employee = await getEmployee(
    context.supabase,
    context.activeOrganization.id,
    id,
  );
  if (!employee) notFound();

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
          <EmployeeChat
            mode="internal"
            employeeId={employee.id}
            employeeName={employee.name}
            greeting={employee.greeting}
          />
        </div>
      )}
    </>
  );
}
