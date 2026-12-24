import type { Metadata } from "next";
import Link from "next/link";
import { acceptInvitationAction } from "@/app/(workspace)/team/actions";
import { InviteSessionHandler } from "@/components/auth/invite-session";
import { SubmitButton } from "@/components/submit-button";
import { getSessionContext } from "@/lib/auth/session";
import { getSupabasePublicConfig } from "@/lib/env";

export const metadata: Metadata = { title: "Join workspace" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const TOKEN_PATTERN = /^[0-9a-f]{32,128}$/i;

export default async function InvitePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token.trim() : "";
  const error = typeof params.error === "string" ? params.error : undefined;
  const validToken = TOKEN_PATTERN.test(token);
  const next = validToken ? `/invite?token=${encodeURIComponent(token)}` : "/invite";
  const encodedNext = encodeURIComponent(next);
  const session = validToken ? await getSessionContext() : null;
  const publicConfig = getSupabasePublicConfig();

  return (
    <div className="auth-card">
      <p className="eyebrow">Workspace invitation</p>
      <h1 className="mt-3 text-[30px] font-medium tracking-[-0.035em]">
        Join your team
      </h1>

      {validToken && publicConfig && (
        <InviteSessionHandler
          supabaseUrl={publicConfig.url}
          supabaseAnonKey={publicConfig.anonKey}
        />
      )}

      {!validToken && (
        <>
          <div className="notice notice-error mt-6" role="alert">
            This invitation link is missing a valid token. Ask the workspace
            owner for a new link.
          </div>
          <Link href="/login" className="btn btn-ghost mt-6 w-full">
            Go to sign in
          </Link>
        </>
      )}

      {validToken && error && (
        <div className="notice notice-error mt-6" role="alert">
          {error}
        </div>
      )}

      {validToken && !session && (
        <>
          <p className="mt-2 text-[13px] leading-relaxed text-muted">
            Sign in, or create an account, with the email address that received
            the invitation. Then open the link again to join.
          </p>
          <Link
            href={`/login?next=${encodedNext}`}
            className="btn btn-primary mt-7 w-full"
          >
            Sign in to accept
          </Link>
          <Link
            href={`/signup?next=${encodedNext}`}
            className="btn btn-ghost mt-3 w-full"
          >
            Create an account
          </Link>
          <a
            href={`/auth/google?next=${encodedNext}`}
            className="btn btn-ghost mt-3 w-full"
          >
            Continue with Google
          </a>
        </>
      )}

      {validToken && session && (
        <>
          <p className="mt-2 text-[13px] leading-relaxed text-muted">
            Your invitation token was found. Continue to join the workspace on
            this account.
          </p>
          <p className="mt-4 text-[12px] text-faint">
            Signed in as {session.user.email ?? "this account"}
          </p>
          <form action={acceptInvitationAction} className="mt-6">
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="returnTo" value="invite" />
            <SubmitButton pendingLabel="Joining…">Join workspace</SubmitButton>
          </form>
        </>
      )}

      <p className="mt-8 border-t border-line pt-5 text-[11px] leading-relaxed text-faint">
        Invitations are single-use, expire after 7 days, and only the signed-in
        recipient email can accept them.
      </p>
    </div>
  );
}
