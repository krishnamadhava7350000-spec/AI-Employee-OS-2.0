import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/workspace/page-header";
import { EmployeeForm } from "@/components/workspace/employee-form";
import { createEmployeeAction } from "@/app/(workspace)/employees/actions";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { listKnowledgeDocuments } from "@/lib/data/knowledge";

export const metadata: Metadata = { title: "New employee" };
export const dynamic = "force-dynamic";

export default async function NewEmployeePage() {
  const context = await requireOrganizationContext();
  if (!canManageOrganization(context.role)) {
    redirect("/employees?error=Only%20owners%20and%20admins%20can%20create%20employees.");
  }

  const documents = await listKnowledgeDocuments(
    context.supabase,
    context.activeOrganization.id,
  );

  return (
    <>
      <PageHeader
        eyebrow="AI employees"
        title="New employee"
        description="Start in draft. Nothing is public until you activate it and share its link."
        actions={
          <Link href="/employees" className="btn btn-ghost btn-sm">
            Back
          </Link>
        }
      />

      <div className="max-w-[900px]">
        <EmployeeForm
          action={createEmployeeAction}
          documents={documents.map((document) => ({
            id: document.id,
            title: document.title,
            status: document.status,
          }))}
          canManage
          submitLabel="Create employee"
          defaults={{
            name: "",
            roleTitle: "Customer assistant",
            persona:
              "You are a warm, concise assistant for this business. Answer only from approved knowledge, be honest when you do not know, and offer a human handoff when the customer is unsure or upset.",
            tone: "Warm, concise and professional",
            languages: ["en"],
            goals: [
              "Answer questions about the business accurately",
              "Escalate anything that needs a person",
            ],
            knowledgeAccess: "all",
            allowedTools: ["request_human_handoff"],
            greeting: "Hi — how can I help today?",
            escalationMessage:
              "I'll pass this to a teammate who can help you further.",
            widgetEnabled: false,
            allowedOrigins: [],
          }}
        />
      </div>
    </>
  );
}
