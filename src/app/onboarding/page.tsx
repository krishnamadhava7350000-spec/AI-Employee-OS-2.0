import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { acceptInvitationAction } from "@/app/(workspace)/team/actions";
import { createOrganizationAction } from "@/app/onboarding/actions";
import { cookies } from "next/headers";
import { WorkspaceObject } from "@/components/workspace/module-object";
import "../(workspace)/workspace.css";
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
    ? (ERROR_MESSAGES[error] ?? error)
    : undefined;

  const theme = (await cookies()).get("aios-workspace-theme")?.value === "light" ? "light" : "dark";
  return (
    <div className="workspace onboarding-shell" data-theme={theme}>
      <div className="w-full max-w-[500px]">
        <div className="mb-7 flex justify-center">
          <Logo />
        </div>

        <div className="panel p-6 sm:p-8">
          <div className="onboarding-intro">
            <div>
              <p className="eyebrow">Owner access</p>
              <h1 className="mt-2 text-[27px] font-medium tracking-[-0.03em]">Name your workspace</h1>
            </div>
            <WorkspaceObject />
          </div>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Your employees, knowledge and customer conversations belong to this organization. You’ll be its owner.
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
                Your workspace link is generated from this name.
              </p>
            </div>

            <SubmitButton pendingLabel="Creating workspace…">
              Create workspace
            </SubmitButton>
          </form>

          <div className="divider my-6" />

          <form action={acceptInvitationAction} className="space-y-3">
            <input type="hidden" name="returnTo" value="onboarding" />
            <label className="field-label" htmlFor="onboarding-invite-token">
              Have an invitation token?
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="onboarding-invite-token"
                name="token"
                type="text"
                className="input min-w-[200px] flex-1 font-mono text-xs"
                placeholder="Paste invitation token"
                required
              />
              <SubmitButton className="btn btn-ghost btn-sm" pendingLabel="Joining…">
                Join workspace
              </SubmitButton>
            </div>
          </form>

          <div className="divider my-6" />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="max-w-[240px] truncate text-[11.5px] text-faint">
              {session.user.email}
            </span>
            <form method="post" action="/auth/sign-out">
              <button
                type="submit"
                className="text-[11.5px] text-muted hover:text-ink"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>

      </div>
    </div>
  );
}
