import type { Metadata } from "next";
import Link from "next/link";
import { resendConfirmationAction, signInAction } from "@/app/(auth)/actions";
import { SubmitButton } from "@/components/submit-button";

import { safeInternalPath } from "@/lib/validation/org";

export const metadata: Metadata = { title: "Sign in" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const ERROR_MESSAGES: Record<string, string> = {
  invalid_credentials: "Email or password is incorrect.",
  invalid_input: "Enter a valid email and password.",
  invalid_email: "Enter a valid email address.",
  email_not_confirmed:
    "Confirm your email address before signing in. Use \"Resend confirmation email\" below if the message did not arrive.",
  email_not_authorized:
    "This project's email service only delivers to addresses on its team. Add this address under Supabase -> Organization -> Team, or configure custom SMTP.",
  rate_limited:
    "Supabase allows 2 confirmation emails per hour on the built-in service. Wait up to an hour, or configure custom SMTP.",
  nothing_to_resend:
    "No new email was sent. If you already confirmed this address, sign in. Otherwise create the account again.",
  resend_failed:
    "The confirmation email could not be resent. Try again shortly.",
  callback_failed:
    "That sign-in link could not be verified. Request a new one and try again.",
  link_expired:
    "That confirmation link has expired or was already used. Sign in with your password, or request a new confirmation email below.",
  oauth_failed:
    "Google sign-in could not be completed. Try again, or sign in with email and password.",
  oauth_cancelled: "Google sign-in was cancelled.",
  email_in_use:
    "An account with this email already exists. Sign in with your email and password to open that workspace — Google sign-in will not create a second one.",
  sign_in_failed: "Sign-in is temporarily unavailable. Try again shortly.",
};

const NOTICE_MESSAGES: Record<string, string> = {
  confirm_email:
    "Check your inbox for the confirmation link. If this address already has an account, no new email is sent. Sign in instead, or resend the confirmation below.",
  confirmation_resent:
    "If that address has an unconfirmed account, a new confirmation link is on its way.",
  signed_out_locally: "You signed out of this browser. The identity service could not confirm sign-out on other devices.",
  password_updated: "Your password was updated. Sign in with your new password.",
  signed_out: "You have been signed out.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const error = typeof params.error === "string" ? params.error : undefined;
  const notice = typeof params.notice === "string" ? params.notice : undefined;
  const next = safeInternalPath(typeof params.next === "string" ? params.next : null, "/dashboard");

  const errorMessage = error
    ? (ERROR_MESSAGES[error] ?? "Sign-in could not be completed.")
    : undefined;
  const noticeMessage = notice ? NOTICE_MESSAGES[notice] : undefined;

  return (
    <div className="auth-card">
      <p className="eyebrow">Employee operations console</p>
      <h1 className="mt-3 text-[30px] font-medium tracking-[-0.035em]">
        Sign in
      </h1>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">
        Access your organization&apos;s workspace and tenant-scoped data.
      </p>

      {noticeMessage && (
        <div className="notice notice-success mt-6">{noticeMessage}</div>
      )}
      {errorMessage && (
        <div
          className="notice notice-error mt-6"
          role="alert"
          aria-live="polite"
        >
          {errorMessage}
        </div>
      )}

      <a href={`/auth/google?next=${encodeURIComponent(next)}`} className="btn btn-ghost mt-7 w-full">
        Continue with Google
      </a>

      <p className="mt-2.5 text-[11px] leading-relaxed text-faint">
        Uses the email on your Google account. If that address already has a
        workspace, you sign into the same one — no second workspace is created.
      </p>

      <p className="my-5 text-center text-[11px] uppercase tracking-[0.14em] text-faint">
        or with email
      </p>

      <form action={signInAction} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <div>
          <label className="field-label" htmlFor="email">
            Work email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@company.com"
            className="input"
            required
          />
        </div>
        <div>
          <label className="field-label" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"
            className="input"
            required
          />
        </div>
        <SubmitButton pendingLabel="Signing in…">Sign in</SubmitButton>
      </form>

      <Link href="/forgot-password" className="mt-4 inline-block text-[12px] underline">Forgot your password?</Link>

      <div className="mt-6 flex items-center justify-between text-[12px] text-muted">
        <span>New to AI Employee OS?</span>
        <Link href={`/signup?next=${encodeURIComponent(next)}`} className="text-ink underline-offset-4 hover:underline">
          Create an account
        </Link>
      </div>

      <details className="mt-6 border-t border-line pt-4 text-[12px] text-muted">
        <summary className="cursor-pointer select-none text-ink">
          Did not get the confirmation email?
        </summary>
        <form action={resendConfirmationAction} className="mt-4 space-y-3">
          <div>
            <label className="field-label" htmlFor="resend-email">
              Email to confirm
            </label>
            <input
              id="resend-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
              className="input"
              required
            />
          </div>
          <SubmitButton pendingLabel="Sending…">
            Resend confirmation email
          </SubmitButton>
        </form>
        <p className="mt-3 text-[11px] leading-relaxed text-faint">
          Supabase&apos;s built-in email service delivers only to addresses on
          the project team and allows 2 emails per hour. Custom SMTP removes
          both limits.
        </p>
      </details>

      <p className="mt-8 border-t border-line pt-5 text-[11px] leading-relaxed text-faint">
        Sessions are verified server-side against Supabase. The browser never
        receives a service-role credential.
      </p>
    </div>
  );
}
