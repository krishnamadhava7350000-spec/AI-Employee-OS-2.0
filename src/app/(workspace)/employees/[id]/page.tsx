import { ProfileHistory } from "@/components/workspace/profile-history";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  deleteEmployeeAction,
  setEmployeeStatusAction,
  updateEmployeeAction,
} from "@/app/(workspace)/employees/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { EmployeeForm, statusBadgeClass } from "@/components/workspace/employee-form";
import { PageHeader } from "@/components/workspace/page-header";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { getEmployee } from "@/lib/data/employees";
import { listKnowledgeDocuments } from "@/lib/data/knowledge";
import { getSiteUrl } from "@/lib/env";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Employee" };
export const dynamic = "force-dynamic";

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function EmployeeDetailPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const context = await requireOrganizationContext();
  const { id } = await params;
  const employee = await getEmployee(
    context.supabase,
    context.activeOrganization.id,
    id,
  );
  if (!employee) notFound();

  const [documents, scopes, retained, query] = await Promise.all([
    listKnowledgeDocuments(context.supabase, context.activeOrganization.id),
    context.supabase
      .from("employee_knowledge_scopes")
      .select("document_id")
      .eq("organization_id", context.activeOrganization.id)
      .eq("employee_id", id),
    employee.status === "archived"
      ? context.supabase.from("conversations").select("id")
          .eq("organization_id", context.activeOrganization.id).eq("employee_id", id).limit(1)
      : Promise.resolve({ data: [], error: null }),
    searchParams,
  ]);

  if (scopes.error || retained.error) throw new Error("Unable to load employee settings and retention status");
  const hasHistory = (retained.data?.length ?? 0) > 0;
  const selectedDocumentIds = (scopes.data ?? []).map((row) =>
    String(row.document_id),
  );
  const canManage = canManageOrganization(context.role);
  const error = typeof query.error === "string" ? query.error : undefined;
  const saved = query.saved === "1";
  const created = query.created === "1";
  const siteUrl = getSiteUrl() ?? "https://your-host";
  const publicUrl = `${siteUrl}/e/${employee.publicId}`;
  const embedUrl = `${siteUrl}/embed/${employee.publicId}`;
  const widgetSnippet = `<script src="${siteUrl}/api/widget" data-employee="${employee.publicId}" async></script>`;

  const lifecycle: { status: "active" | "paused" | "archived"; label: string }[] =
    employee.status === "draft"
      ? [
          { status: "active", label: "Activate" },
          { status: "archived", label: "Archive" },
        ]
      : employee.status === "active"
        ? [
            { status: "paused", label: "Pause" },
            { status: "archived", label: "Archive" },
          ]
        : employee.status === "paused"
          ? [
              { status: "active", label: "Reactivate" },
              { status: "archived", label: "Archive" },
            ]
          : [];

  return (
    <>
      <PageHeader
        eyebrow="AI employee"
        title={employee.name}
        description={employee.roleTitle}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className={statusBadgeClass(employee.status)}>
              {employee.status}
            </span>
            <Link
              href={`/employees/${employee.id}/playground`}
              className="btn btn-ghost btn-sm"
            >
              Playground
            </Link>
            <Link href="/employees" className="btn btn-ghost btn-sm">
              Back
            </Link>
          </div>
        }
      />

      {created && (
        <div className="notice notice-success mb-4" role="status">
          Employee created in draft. Add knowledge, test it, then activate.
        </div>
      )}
      {saved && (
        <div className="notice notice-success mb-4" role="status">
          Changes saved.
        </div>
      )}
      {error && (
        <div className="notice notice-error mb-4" role="alert">
          {error}
        </div>
      )}

      <div className="grid gap-3 xl:grid-cols-[1.45fr_0.55fr]">
        <div>
          {employee.status === "archived" ? (
            <section className="panel p-6">
              <span className="badge">Archived</span>
              <h2 className="mt-3 text-[17px] font-medium">
                This employee is read-only
              </h2>
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                Archived employees cannot be edited, reactivated or used by
                customers. {hasHistory
                  ? "This workspace keeps the employee and its conversation history."
                  : "Permanent removal deletes the employee and its knowledge selections. Retained activity can prevent removal."}
              </p>
              {canManage && !hasHistory && (
                <form action={deleteEmployeeAction} className="mt-5">
                  <input type="hidden" name="employeeId" value={employee.id} />
                  <ConfirmSubmitButton
                    message="Delete this archived employee permanently?"
                    className="btn btn-ghost btn-sm text-danger"
                  >
                    Delete permanently
                  </ConfirmSubmitButton>
                </form>
              )}
            </section>
          ) : (
            <EmployeeForm key={employee.updatedAt}
              action={updateEmployeeAction}
              employeeId={employee.id}
              updatedAt={employee.updatedAt}
              defaults={{
                name: employee.name,
                roleTitle: employee.roleTitle,
                voiceProfile: employee.voiceProfile,
                captureFields: employee.captureFields,
                persona: employee.persona,
                tone: employee.tone,
                languages: employee.languages,
                goals: employee.goals,
                knowledgeAccess: employee.knowledgeAccess,
                allowedTools: employee.allowedTools,
                greeting: employee.greeting,
                escalationMessage: employee.escalationMessage,
                widgetEnabled: employee.widgetEnabled,
                allowedOrigins: employee.allowedOrigins,
                selectedDocumentIds,
              }}
              documents={documents.map((document) => ({
                id: document.id,
                title: document.title,
                status: document.status,
              }))}
              canManage={canManage}
              submitLabel="Save changes"
              readOnlyReason={
                canManage
                  ? undefined
                  : "Your role can view this employee but cannot change it."
              }
            />
          )}
        </div>

        <aside className="min-w-0 space-y-3">
          {canManage && employee.status !== "archived" && (
            <ProfileHistory employee={employee} client={context.supabase} />
          )}
          <section className="panel">
            <div className="panel-head">
              <h2 className="text-[13.5px] font-medium">Public surface</h2>
              <span className="badge">
                {employee.status === "active" ? "Live" : "Off"}
              </span>
            </div>
            <div className="space-y-4 p-5">
              {employee.status === "active" ? (
                <>
                  <div>
                    <p className="eyebrow text-[8.5px]">Chat link</p>
                    <Link
                      href={`/e/${employee.publicId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 block break-all font-mono text-[10.5px] text-accent hover:underline"
                    >
                      {publicUrl}
                    </Link>
                  </div>
                  {employee.widgetEnabled && (
                    <>
                      <div>
                        <p className="eyebrow text-[8.5px]">Embed link</p>
                        <Link
                          href={`/embed/${employee.publicId}`}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 block break-all font-mono text-[10.5px] text-muted hover:text-ink"
                        >
                          {embedUrl}
                        </Link>
                      </div>
                      <div>
                        <p className="eyebrow text-[8.5px]">Widget snippet</p>
                        <pre className="mt-1.5 overflow-x-auto rounded-lg border border-line bg-field p-3 font-mono text-[9.5px] leading-relaxed text-ink">
                          {widgetSnippet}
                        </pre>
                      </div>
                    </>
                  )}
                  <p className="border-t border-line pt-3 text-[10.5px] leading-relaxed text-faint">
                    Cross-origin embeds are rejected unless their origin is in
                    the allowed list.
                  </p>
                </>
              ) : (
                <p className="text-[12px] leading-relaxed text-muted">
                  Activate this employee to open its chat link and generate a
                  widget snippet.
                </p>
              )}
            </div>
          </section>

          {employee.status !== "archived" && canManage && (
            <section className="panel">
              <div className="panel-head">
                <h2 className="text-[13.5px] font-medium">Lifecycle</h2>
                <span className="badge">Controlled</span>
              </div>
              <div className="space-y-3 p-5">
                {lifecycle.map((transition) => (
                  <form
                    key={transition.status}
                    action={setEmployeeStatusAction}
                    className="flex items-center justify-between gap-3"
                  >
                    <input type="hidden" name="employeeId" value={employee.id} />
                    <input
                      type="hidden"
                      name="status"
                      value={transition.status}
                    />
                    <span className="text-[11.5px] text-faint">
                      {transition.status === "active"
                        ? "Answer customers and allow sessions."
                        : transition.status === "paused"
                          ? "Stop new customer sessions."
                          : "Permanently read-only."}
                    </span>
                    <ConfirmSubmitButton
                      message={
                        transition.status === "archived"
                          ? "Archive this employee? This cannot be undone."
                          : `Change status to ${transition.status}?`
                      }
                      className="btn btn-ghost btn-sm shrink-0"
                    >
                      {transition.label}
                    </ConfirmSubmitButton>
                  </form>
                ))}
                <p className="border-t border-line pt-3 text-[10.5px] leading-relaxed text-faint">
                  The database enforces transitions: archived is terminal.
                </p>
              </div>
            </section>
          )}

          <section className="panel p-5">
            <p className="eyebrow text-[8.5px]">Record</p>
            <dl className="mt-3 space-y-3">
              {[
                ["Internal id", employee.id],
                ["Public id", employee.publicId],
                ["Created", formatDate(employee.createdAt)],
                ["Updated", formatDate(employee.updatedAt)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[10.5px] text-faint">{label}</dt>
                  <dd className="mt-0.5 break-all font-mono text-[10px] text-muted">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </aside>
      </div>
    </>
  );
}
