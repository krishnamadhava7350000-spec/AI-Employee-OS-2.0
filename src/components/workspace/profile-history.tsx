import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { releaseEmployeeProfile } from "@/app/(workspace)/employees/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { revisionSchema } from "@/lib/data/revisions";
import type { EmployeeRecord } from "@/lib/data/employees";
import { formatDate } from "@/lib/format";

export async function ProfileHistory({
  employee,
  client,
}: {
  employee: EmployeeRecord;
  client: SupabaseClient;
}) {
  const history = () =>
    client
      .from("employee_revisions")
      .select("revision,profile,trial,created_at")
      .eq("organization_id", employee.organizationId)
      .eq("employee_id", employee.id)
      .order("revision", { ascending: false });
  const [recent, released] = await Promise.all([history().limit(20), history().eq("trial", false).limit(2)]);
  if (recent.error || released.error || !released.data?.length) {
    return (
      <p role="alert" className="notice">
        Profile history is unavailable. Reload to check the current version.
      </p>
    );
  }
  const current = revisionSchema.parse(released.data[0]);
  const versions = [
    ...recent.data,
    ...released.data.filter((r) => !recent.data.some((x) => x.revision === r.revision)),
  ];
  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="text-sm font-medium">Profile history</h2>
        <span className="badge badge-accent">Current v{current.revision}</span>
      </div>
      <div className="space-y-3 p-4 text-sm">
        <p className="text-xs text-muted">
          New chats use the current profile. Existing chats keep their version. Permissions always follow the
          latest settings. Promoting and direct edits run the 20-case deterministic policy gate before publishing.
        </p>
        {versions.map((row) => {
          const { revision, profile, trial } = revisionSchema.parse(row);
          if (revision === current.revision) return null;
          const keys = (Object.keys(profile) as (keyof typeof profile)[]).filter(
            (k) => JSON.stringify(profile[k]) !== JSON.stringify(current.profile[k]),
          );
          const verb = trial ? "Promote" : "Restore";
          const label = (item: string | string[]) =>
            (Array.isArray(item) ? item.join(", ") : item) || "Empty";
          return (
            <details key={revision} className="rounded-xl border border-line p-3">
              <summary className="cursor-pointer font-medium">
                v{revision} · {trial ? "Private trial" : "Previous"} · {keys.length} changes
              </summary>
              <p className="mt-2 text-xs text-muted">{formatDate(row.created_at)}</p>
              {keys.map((key) => (
                <div key={key} className="my-3 break-words text-xs">
                  <strong className="capitalize">{key.replaceAll("_", " ")}</strong>
                  <p className="text-muted">Current · {label(current.profile[key])}</p>
                  <p>
                    v{revision} · {label(profile[key])}
                  </p>
                </div>
              ))}
              <form action={releaseEmployeeProfile} className="mt-3 flex flex-wrap gap-2">
                <input type="hidden" name="employeeId" value={employee.id} />
                <input type="hidden" name="organizationId" value={employee.organizationId} />
                <input type="hidden" name="revision" value={revision} />
                <input type="hidden" name="updatedAt" value={employee.updatedAt} />
                <Link
                  className="btn btn-ghost btn-sm"
                  href={`/employees/${employee.id}/playground?revision=${revision}`}
                >
                  Try v{revision}
                </Link>
                {keys.length > 0 && (
                  <ConfirmSubmitButton
                    className="btn btn-primary btn-sm"
                    message={`${verb} version ${revision} for new conversations? This will replace the current profile and discard unsaved edits.`}
                  >
                    {verb} v{revision}
                  </ConfirmSubmitButton>
                )}
              </form>
            </details>
          );
        })}
      </div>
    </section>
  );
}
