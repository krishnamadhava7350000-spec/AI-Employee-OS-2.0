import { briefSpeechUrl } from "@/lib/brief-speech";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/workspace/page-header";
import { EmployeeSetup } from "@/components/workspace/employee-setup";
import { createEmployeeAction } from "@/app/(workspace)/employees/actions";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { listKnowledgeDocuments } from "@/lib/data/knowledge";

export const metadata: Metadata = { title: "New employee" };
export const dynamic = "force-dynamic";

export default async function NewEmployeePage({ searchParams }: {
  searchParams: Promise<{ error?: string }>;
}) {
  const context = await requireOrganizationContext();
  if (!canManageOrganization(context.role)) {
    redirect("/employees?error=Only%20owners%20and%20admins%20can%20create%20employees.");
  }

  const [documents, { error }] = await Promise.all([
    listKnowledgeDocuments(context.supabase, context.activeOrganization.id),
    searchParams,
  ]);

  return (
    <>
      <PageHeader
        eyebrow="AI employees"
        title="New employee"
        description="Create a private draft to test in the Playground before activating it."
        actions={
          <Link href="/employees" className="btn btn-ghost btn-sm">
            Back
          </Link>
        }
      />

      {typeof error === "string" && error && <p className="notice notice-error mb-4" role="alert">{error.slice(0, 220)}</p>}
      <EmployeeSetup
        key={context.activeOrganization.id}
        action={createEmployeeAction}
        localTelugu={Boolean(briefSpeechUrl())}
        organizationId={context.activeOrganization.id}
        documents={documents.map(({ id, title, status }) => ({ id, title, status }))}
      />
    </>
  );
}
