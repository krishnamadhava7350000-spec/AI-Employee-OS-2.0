import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOutAction } from "@/app/(auth)/actions";
import { createOrganizationAction } from "@/app/onboarding/actions";
import { Logo } from "@/components/logo";
import { SubmitButton } from "@/components/submit-button";
import { getSessionContext } from "@/lib/auth/session";
import { listMemberships } from "@/lib/data/orgs";
import { getSupabaseEnvStatus } from "@/lib/env";

export const metadata: Metadata = { title: "Create workspace" };

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const ERROR_MESSAGES: Record<string, string> = {
  invalid_name: "Use a name between 2 and 80 characters.",
  create_failed:
    "The workspace could not be created. Check the database migration and try again.",
  slug_conflict:
    "That workspace name is taken. Try a slightly different name.",
};

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  if (!getSupabaseEnvStatus().configured) redirect("/setup");

  const session = await getSessionContext();
  if (!session) redirect("/login");

  const memberships = await listMemberships(session.supabase, session.user.id);
  if (memberships.length > 0) redirect("/dashboard");

  const params = await searchParams;
  const error = typeof params.error === "string" ? params.error : undefined;
  const errorMessage = error
    ? (ERROR_MESSAGES[error] ?? "The workspace could not be created.")
    : undefined;

  return (
    <div className="onboarding-shell grid-surface">
      <div className="w-full max-w-[500px]">
        <div className="mb-7 flex justify-center">
          <Logo />
        </div>

        <div className="panel p-6 sm:p-8">
          <div className="flex items-center justify-between gap-3">
            <span className="eyebrow">Step 1 of 1</span>
            <span className="badge badge-accent">Owner access</span>
          </div>

          <h1 className="mt-4 text-[27px] font-medium tracking-[-0.03em]">
            Name your workspace
          </h1>
          <p className="mt-2 text-[12.5px] leading-[1.65] text-muted">
            This becomes your organization — the tenant boundary for employees,
            knowledge and customer sessions. You will be its owner.
          </p>

          {errorMessage && (
            <div
              className="notice notice-error mt-5"
              role="alert"
              aria-live="polite"
            >
              {errorMessage}
            </div>
          )}

          <form action={createOrganizationAction} className="mt-6 space-y-5">
            <div>
              <label className="field-label" htmlFor="name">
                Organization name
              </label>
              <input
                id="name"
                name="name"
                type="text"
                className="input"
                placeholder="Northwind Studio"
                minLength={2}
                maxLength={80}
                autoComplete="organization"
                autoFocus
                required
              />
              <p className="mt-2 text-[11px] leading-relaxed text-faint">
                A URL-safe identifier is generated automatically. Tenant access
                is enforced by Postgres policy, not by this form.
              </p>
            </div>

            <SubmitButton pendingLabel="Creating workspace…">
              Create workspace
            </SubmitButton>
          </form>

          <div className="divider my-6" />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="max-w-[240px] truncate text-[11.5px] text-faint">
              {session.user.email}
            </span>
            <form action={signOutAction}>
              <button
                type="submit"
                className="text-[11.5px] text-muted hover:text-ink"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>

        <p className="mt-5 text-center font-mono text-[9px] uppercase tracking-[0.12em] text-faint">
          One RPC · atomic organization + owner membership
        </p>
      </div>
    </div>
  );
}
