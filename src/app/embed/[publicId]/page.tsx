import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EmployeeChat } from "@/components/chat/employee-chat";
import { getEmployeeByPublicId } from "@/lib/data/employees";
import {
  createSupabaseServiceClient,
  isServiceRoleConfigured,
} from "@/lib/supabase/service";

export const metadata: Metadata = {
  title: "Assistant",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function EmbedEmployeePage({
  params,
}: {
  params: Promise<{ publicId: string }>;
}) {
  if (!isServiceRoleConfigured()) {
    return (
      <main className="flex min-h-screen items-center justify-center p-5">
        <p className="text-center text-[12px] text-muted">
          This assistant is not configured yet.
        </p>
      </main>
    );
  }

  const { publicId } = await params;
  const service = createSupabaseServiceClient();
  const employee = await getEmployeeByPublicId(service, publicId);

  if (!employee || employee.status !== "active" || !employee.widgetEnabled) {
    notFound();
  }

  return (
    <main className="min-h-screen">
      <EmployeeChat
        mode="public"
        publicId={employee.publicId}
        employeeName={employee.name}
        greeting={employee.greeting}
        compact
      />
    </main>
  );
}
