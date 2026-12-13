import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/workspace/page-header";
import { WorkflowEditor } from "@/components/workspace/workflow-editor";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";

export const metadata = { title: "Workflow simulator" };

export default async function SimulatorPage() {
  const context = await requireOrganizationContext();
  if (!canManageOrganization(context.role)) redirect("/employees");
  return <>
    <PageHeader eyebrow="AI employees" title="Workflow simulator"
      description="Test a routing decision with fictional data. Runs stay in this tab and clear on reload. No customer contact or live changes."
      actions={<Link href="/employees" className="btn btn-ghost">All employees</Link>} />
    <WorkflowEditor key={context.activeOrganization.id} />
  </>;
}
