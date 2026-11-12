import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmployeeChat } from "@/components/chat/employee-chat";
import { Logo } from "@/components/logo";
import { getEmployeeByPublicId } from "@/lib/data/employees";
import {
  createSupabaseServiceClient,
  isServiceRoleConfigured,
} from "@/lib/supabase/service";

export const metadata: Metadata = { title: "Chat" };
export const dynamic = "force-dynamic";

export default async function PublicEmployeePage({
  params,
}: {
  params: Promise<{ publicId: string }>;
}) {
  if (!isServiceRoleConfigured()) {
    return (
      <main className="flex min-h-screen items-center justify-center px-5">
        <div className="panel max-w-[460px] p-7 text-center">
          <span className="badge badge-warn">Not configured</span>
          <h1 className="mt-4 text-[22px] font-medium">
            This assistant is not available yet
          </h1>
          <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
            The workspace owner still needs to finish connecting the server-side
            chat configuration.
          </p>
          <Link href="/" className="btn btn-ghost btn-sm mt-5">
            Back to home
          </Link>
        </div>
      </main>
    );
  }

  const { publicId } = await params;
  const service = createSupabaseServiceClient();
  const employee = await getEmployeeByPublicId(service, publicId);

  if (!employee || employee.status !== "active") notFound();

  return (
    <div className="min-h-screen">
      <header className="border-b border-line">
        <div className="shell flex h-[62px] items-center justify-between gap-4">
          <Logo />
          <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-faint">
            Employee chat
          </span>
        </div>
      </header>

      <main className="shell py-6 sm:py-10">
        <div className="mx-auto max-w-[780px]">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="eyebrow text-[8.5px]">Assistant</p>
              <h1 className="mt-1 text-[22px] font-medium tracking-[-0.02em]">
                {employee.name}
              </h1>
              <p className="mt-1 text-[12px] text-muted">
                {employee.roleTitle}
              </p>
            </div>
            <span className="badge badge-accent">Verified actions only</span>
          </div>

          <EmployeeChat
            mode="public"
            publicId={employee.publicId}
            employeeName={employee.name}
            greeting={employee.greeting}
          />

          <p className="mt-4 text-center text-[10px] leading-relaxed text-faint">
            This assistant is grounded in approved business knowledge. Sensitive
            actions require your confirmation. Do not share passwords, card
            numbers or government ids.
          </p>
        </div>
      </main>
    </div>
  );
}
