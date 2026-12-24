import type { Metadata } from "next";
import Link from "next/link";
import { signUpAction } from "@/app/(auth)/actions";
import { SubmitButton } from "@/components/submit-button";
import { safeInternalPath } from "@/lib/validation/org";

export const metadata: Metadata = { title: "Create account" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const ERROR_MESSAGES: Record<string, string> = {
  invalid_input:
    "Check your details. Use a valid email and a password of at least 8 characters.",
  password_mismatch: "The passwords do not match.",
  weak_password: "That password is too weak. Use at least 8 characters.",
  already_registered:
    "An account with this email already exists. Sign in instead.",
  email_not_authorized:
    "This project's email service only delivers to addresses on its team. Add this address under Supabase -> Organization -> Team, or configure custom SMTP.",
  rate_limited:
    "Supabase allows 2 confirmation emails per hour on the built-in service. Wait up to an hour, or configure custom SMTP. Repeating the same request will not send another email.",
  invalid_email: "Enter a valid email address.",
  signup_disabled: "Account creation is disabled on this Supabase project.",
  signup_failed: "Could not create the account. Try again shortly.",
};

export default async function SignupPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const error = typeof params.error === "string" ? params.error : undefined;
  const errorMessage = error
    ? (ERROR_MESSAGES[error] ?? "Could not create the account.")
    : undefined;
  const next = safeInternalPath(
    typeof params.next === "string" ? params.next : null,
    "/onboarding",
  );
  const encodedNext = encodeURIComponent(next);

  return (
    <div className="auth-card">
      <p className="eyebrow">Start a workspace</p>
      <h1 className="mt-3 text-[30px] font-medium tracking-[-0.035em]">
        Create your account
      </h1>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">
        You&apos;ll create the organization and become its owner in the next
        step.
      </p>

      {errorMessage && (
        <div
          className="notice notice-error mt-6"
          role="alert"
          aria-live="polite"
        >
          {errorMessage}
        </div>
      )}

      <a href={`/auth/google?next=${encodedNext}`} className="btn btn-ghost mt-7 w-full">
        Continue with Google
      </a>

      <p className="mt-2.5 text-[11px] leading-relaxed text-faint">
        Uses the email on your Google account. If that address already has a
        workspace, you sign into the same one — no second workspace is created.
      </p>

      <p className="my-5 text-center text-[11px] uppercase tracking-[0.14em] text-faint">
        or with email
      </p>

      <form action={signUpAction} className="space-y-4">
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
            autoComplete="new-password"
            placeholder="At least 8 characters"
            minLength={8}
            maxLength={72}
            className="input"
            required
          />
        </div>
        <div>
          <label className="field-label" htmlFor="confirmPassword">
            Confirm password
          </label>
          <input
            id="confirmPassword"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            placeholder="Repeat your password"
            minLength={8}
            maxLength={72}
            className="input"
            required
          />
        </div>
        <SubmitButton pendingLabel="Creating account…">
          Create account
        </SubmitButton>
      </form>

      <div className="mt-6 flex items-center justify-between text-[12px] text-muted">
        <span>Already have an account?</span>
        <Link href={`/login?next=${encodedNext}`} className="text-ink underline-offset-4 hover:underline">
          Sign in
        </Link>
      </div>

      <p className="mt-8 border-t border-line pt-5 text-[11px] leading-relaxed text-faint">
        Account creation uses Supabase Auth. Google sign-in needs no email
        confirmation. With email and password, confirmation is required when
        the project enables it.
      </p>
    </div>
  );
}
