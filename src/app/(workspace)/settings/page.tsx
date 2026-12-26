import Link from "next/link";
import type { Metadata } from "next";
import { updateOrganizationAction } from "@/app/(workspace)/actions";
import { PageHeader } from "@/components/workspace/page-header";
import { SubmitButton } from "@/components/submit-button";
import { emailDiffers, signInMethods } from "@/lib/auth/methods";
import { canManageBilling, canManageOrganization, roleLabel } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { getProviderStatus, publicChatLabel } from "@/lib/providers";
import { isServiceRoleConfigured } from "@/lib/supabase/service";

export const metadata: Metadata = { title: "Settings" };

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const ERROR_MESSAGES: Record<string, string> = {
  forbidden: "Only owners and admins can change organization settings.",
  invalid_name: "Use a name between 2 and 80 characters.",
  update_failed: "The organization could not be updated. Try again.",
  linking_disabled:
    "Supabase manual linking is disabled for this project. Enable it under Authentication -> Providers (Enable Manual Linking), then try again.",
  oauth_cancelled: "Google linking was cancelled.",
  oauth_failed: "Google could not be linked. Try again.",
  link_failed: "Google could not be linked. Try again.",
  email_in_use:
    "That Google address already belongs to a different account, so Supabase will not link it here.",
};

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const context = await requireOrganizationContext();
  const params = await searchParams;
  const error = typeof params.error === "string" ? params.error : undefined;
  const saved = params.saved === "1";
  const canManage = canManageOrganization(context.role);
  const canBill = canManageBilling(context.role);
  const provider = getProviderStatus();
  const serviceRole = isServiceRoleConfigured();
  const publicChat = publicChatLabel(serviceRole, provider.mode);
  const accountEmail = context.user.email ?? null;
  const methods = signInMethods(context.user);
  const linked = params.linked === "google";
  const hasGoogleIdentity = methods.some(
    (method) => method.provider === "google",
  );
  const canLinkGoogle =
    !hasGoogleIdentity && methods.some((method) => method.provider === "email");
  const differingMethod = methods.find((method) =>
    emailDiffers(method.email, accountEmail),
  );
  const methodsExplanation = differingMethod
    ? `The ${differingMethod.label} identity uses ${differingMethod.email}, which is different from this account's email (${accountEmail ?? "unknown"}). Supabase stores the identity on this account, so both sign-in methods still open this workspace.`
    : methods.length > 1
      ? "These identities share one Supabase account. Supabase links identities with the same verified email, which is why Google and password sign-in open this workspace instead of creating another one."
      : "Supabase links identities with the same verified email. Adding Google sign-in with this address opens this same workspace instead of creating another one.";

  const errorMessage = error
    ? (ERROR_MESSAGES[error] ?? "The change could not be applied.")
    : undefined;

  return (
    <>
      <PageHeader
        eyebrow="Configuration"
        title="Settings"
        description="Organization profile and account security for the active workspace."
        actions={<span className="badge">{roleLabel(context.role)}</span>}
      />

      <div className="max-w-[780px] space-y-3">
        {saved && (
          <div className="notice notice-success" role="status">
            Workspace settings saved.
          </div>
        )}
        {linked && (
          <div className="notice notice-success" role="status">
            Google is now linked to this account. Both sign-in methods open this
            workspace.
          </div>
        )}
        {errorMessage && (
          <div className="notice notice-error" role="alert">
            {errorMessage}
          </div>
        )}

        <section className="panel">
          <div className="panel-head">
            <h2 className="text-[13.5px] font-medium">Organization profile</h2>
            <span className="badge">{canManage ? "Editable" : "Read only"}</span>
          </div>

          <form action={updateOrganizationAction} className="space-y-5 p-5">
            <div>
              <label className="field-label" htmlFor="name">
                Organization name
              </label>
              <input
                id="name"
                name="name"
                type="text"
                className="input"
                defaultValue={context.activeOrganization.name}
                minLength={2}
                maxLength={80}
                autoComplete="organization"
                disabled={!canManage}
                required
              />
            </div>

            <div>
              <label className="field-label" htmlFor="slug">
                Slug
              </label>
              <input
                id="slug"
                type="text"
                className="input font-mono text-[12px]"
                value={context.activeOrganization.slug}
                disabled
                readOnly
              />
              <p className="mt-2 text-[11px] leading-relaxed text-faint">
                Slugs are stable tenant identifiers and cannot be edited.
              </p>
            </div>

            <div className="flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="max-w-[420px] text-[11px] leading-relaxed text-faint">
                Changes are authorized twice: in the server action and by the
                Postgres update policy. A blocked write affects zero rows.
              </p>
              {canManage && (
                <SubmitButton
                  className="btn btn-primary btn-sm shrink-0"
                  pendingLabel="Saving…"
                >
                  Save changes
                </SubmitButton>
              )}
            </div>
          </form>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="text-[13.5px] font-medium">Runtime capabilities</h2>
            <span
              className={
                provider.mode === "experiential"
                  ? "badge badge-accent"
                  : "badge badge-warn"
              }
            >
              {provider.mode}
            </span>
          </div>
          <dl className="divide-y divide-line">
            {[
              ["AI provider", provider.label],
              ["Chat model", provider.model],
              ["Embedding model", provider.embeddingModel],
              ["Spending policy", provider.spendPolicy],
              [
                "Server-only service key",
                serviceRole ? "Configured" : "Not configured",
              ],
              ["Public chat", publicChat],
            ].map(([label, value]) => (
              <div
                key={label}
                className="flex items-center justify-between gap-4 px-5 py-3.5"
              >
                <dt className="text-[11.5px] text-faint">{label}</dt>
                <dd
                  className={
                    value === "Not configured" ||
                    value === "Disabled" ||
                    value === "Blocked — no provider"
                      ? "font-mono text-[10.5px] text-warning"
                      : "font-mono text-[10.5px] text-muted"
                  }
                >
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <p className="border-t border-line px-5 py-3.5 text-[10.5px] leading-relaxed text-faint">
            {provider.detail}
          </p>
          {canBill && (
            <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3.5">
              <Link href="/billing/plans" className="btn btn-ghost btn-sm">
                Plans &amp; tiers
              </Link>
              <Link href="/billing" className="btn btn-ghost btn-sm">
                Billing &amp; usage
              </Link>
              <Link href="/billing/pricing" className="btn btn-ghost btn-sm">
                Customer pricing draft
              </Link>
              <Link href="/calls/studio?tab=plan" className="btn btn-ghost btn-sm">
                Sandbox credits
              </Link>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="text-[13.5px] font-medium">Account</h2>
            <span className="badge">Supabase session</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-5 p-5">
            <div className="min-w-0">
              <p className="eyebrow text-[8.5px]">Signed in as</p>
              <p className="mt-1.5 truncate text-[13px]">
                {context.user.email ?? "—"}
              </p>
              <p className="mt-1 break-all font-mono text-[10px] text-faint">
                {context.user.id}
              </p>
            </div>
            <form method="post" action="/auth/sign-out">
              <button type="submit" className="btn btn-ghost btn-sm">
                Sign out
              </button>
            </form>
          </div>

          <div className="border-t border-line px-5 py-4">
            <p className="eyebrow text-[8.5px]">Sign-in methods</p>
            <ul className="mt-2.5 space-y-2">
              {methods.map((method) => {
                const differs = emailDiffers(method.email, accountEmail);
                return (
                  <li
                    key={method.provider}
                    className="flex flex-wrap items-center gap-2.5"
                  >
                    <span className="badge" title={method.detail}>
                      {method.label}
                    </span>
                    <span className="break-all font-mono text-[10.5px] text-muted">
                      {method.email ?? "no address reported"}
                    </span>
                    {differs && (
                      <span className="badge badge-warn">
                        Differs from account email
                      </span>
                    )}
                  </li>
                );
              })}
              {methods.length === 0 && (
                <li className="text-[11px] text-faint">
                  Supabase reported no linked identity for this session.
                </li>
              )}
            </ul>
            <p className="mt-3 text-[11px] leading-relaxed text-faint">
              {methodsExplanation}
            </p>
            {canLinkGoogle && (
              <div className="mt-3.5 flex flex-wrap items-center gap-3">
                <a href="/auth/link-google" className="btn btn-ghost btn-sm">
                  Link Google to this account
                </a>
                <span className="text-[10.5px] text-faint">
                  Uses Supabase manual linking.
                </span>
              </div>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="text-[13.5px] font-medium">Security posture</h2>
            <span className="badge badge-accent">Enforced</span>
          </div>
          <ul className="space-y-3 p-5">
            {[
              "RLS is enabled on every tenant table; browser roles have narrow, explicit grants.",
              "Employee, knowledge and conversation ids are always scoped by organization and re-checked in code.",
              "The service-role key is server-only and never imported into client components.",
              "Sensitive actions require single-use confirmation with leases and fencing.",
              "Audit events are append-only and readable by owners and admins only.",
              "Provider adapters stay locked until explicitly configured; no paid fallback is automatic.",
            ].map((item) => (
              <li
                key={item}
                className="flex gap-2.5 text-[12px] leading-[1.6] text-muted"
              >
                <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" />
                {item}
              </li>
            ))}
          </ul>
        </section>

        <p className="px-1 text-[10.5px] leading-relaxed text-faint">
          Browser voice is available in the Playground. The Calls page uses
          the server’s carrier configuration.
        </p>
      </div>
    </>
  );
}
