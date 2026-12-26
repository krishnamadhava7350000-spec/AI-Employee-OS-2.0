import { PageLinks } from "@/components/workspace/page-links";
import { pageNumber } from "@/lib/data/pages";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/workspace/page-header";
import { statusBadgeClass } from "@/components/workspace/employee-form";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { listEmployeesPage } from "@/lib/data/employees";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Employees" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const context = await requireOrganizationContext();
  const params = await searchParams;
  const page = pageNumber(params.page);
  const { rows: employees, total } = await listEmployeesPage(
    context.supabase, context.activeOrganization.id, page,
  );
  const error = typeof params.error === "string" ? params.error : undefined;
  const canManage = canManageOrganization(context.role);

  return (
    <>
      <PageHeader
        eyebrow="AI employees"
        title="Your team"
        description="Each employee has its own persona, goals, knowledge scope and tool allowlist. Public ids are separate from internal ids."
        actions={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              <Link href="/employees/simulator" className="btn btn-ghost btn-sm">Workflow simulator</Link>
              <Link href="/employees/new" className="btn btn-primary btn-sm">
                New employee
              </Link>
            </div>
          ) : (
            <span className="badge">Read only</span>
          )
        }
      />

      {error && (
        <div className="notice notice-error mb-4" role="alert">
          {error}
        </div>
      )}

      <PageLinks path="/employees" page={page} total={total} />
      {page > 1 && !employees.length ? null : !employees.length ? (
        <section className="panel p-8 text-center">
          <span className="badge">No employees</span>
          <h2 className="mt-4 text-[20px] font-medium tracking-[-0.02em]">
            Create your first AI employee
          </h2>
          <p className="mx-auto mt-2 max-w-[440px] text-[12.5px] leading-relaxed text-muted">
            Start in draft, configure knowledge and tools, test in the
            playground, then activate it for customers.
          </p>
          {canManage && (
            <Link href="/employees/new" className="btn btn-primary btn-sm mt-5">
              New employee
            </Link>
          )}
        </section>
      ) : (
        <section className="panel overflow-hidden">
          <div className="panel-head">
            <h2 className="text-[13.5px] font-medium">Directory</h2>
            <span className="badge">
              {total} {total === 1 ? "employee" : "employees"}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="member-table">
              <thead>
                <tr>
                  <th scope="col">Employee</th>
                  <th scope="col">Status</th>
                  <th scope="col">Knowledge</th>
                  <th scope="col">Tools</th>
                  <th scope="col">Public</th>
                  <th scope="col">Updated</th>
                </tr>
              </thead>
              <tbody>
                {employees.map((employee) => (
                  <tr key={employee.id}>
                    <td data-label="Employee">
                      <Link
                        href={`/employees/${employee.id}`}
                        className="block min-w-0 hover:text-accent"
                      >
                        <span className="block text-[13px] font-medium">
                          {employee.name}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-faint">
                          {employee.roleTitle}
                        </span>
                      </Link>
                    </td>
                    <td data-label="Status">
                      <span className={statusBadgeClass(employee.status)}>
                        {employee.status}
                      </span>
                    </td>
                    <td data-label="Knowledge" className="text-muted">
                      {employee.knowledgeAccess === "all"
                        ? "All"
                        : employee.knowledgeAccess === "selected"
                          ? "Selected"
                          : "None"}
                    </td>
                    <td data-label="Tools" className="text-muted">
                      {employee.allowedTools.length === 0
                        ? "None"
                        : employee.allowedTools.length}
                    </td>
                    <td data-label="Public">
                      {employee.status === "active" ? (
                        <Link
                          href={`/e/${employee.publicId}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11.5px] text-accent hover:underline"
                        >
                          Open chat
                        </Link>
                      ) : (
                        <span className="text-[11px] text-faint">
                          Activate first
                        </span>
                      )}
                    </td>
                    <td data-label="Updated" className="whitespace-nowrap text-[11.5px] text-muted">
                      {formatDate(employee.updatedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="notice mt-4">
        <span className="badge shrink-0">Isolation</span>
        <span>
          Every query is scoped to{" "}
          <span className="font-mono text-[10.5px]">
            {context.activeOrganization.slug}
          </span>{" "}
          in the server action and again by Postgres RLS. A guessed employee id
          from another tenant returns nothing.
        </span>
      </div>
    </>
  );
}
