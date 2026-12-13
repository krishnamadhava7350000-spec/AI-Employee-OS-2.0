import type { Metadata } from "next";
import Link from "next/link";
import { requestPasswordReset } from "@/app/(auth)/recovery-actions";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Recover your account" };

export default async function ForgotPassword({ searchParams }: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { notice, error } = await searchParams;
  return <div className="auth-card">
    <h1 className="text-3xl">Recover your account</h1>
    <p className="mt-3 text-sm text-muted">Enter your work email, then open the recovery link in this browser.</p>
    {notice === "sent" && <p role="status" className="notice notice-success mt-4">If this address can receive a recovery email, check your inbox for the link.</p>}
    {error && <p role="alert" className="notice notice-error mt-4">{error === "email" ? "Enter a valid email address."
      : error === "unavailable" ? "Password recovery is temporarily unavailable."
      : "This link could not be used. Request a fresh recovery link and open it in this browser."}</p>}
    <form action={requestPasswordReset} className="mt-6 space-y-4">
      <label className="field-label" htmlFor="recovery-email">Work email</label>
      <input id="recovery-email" className="input" type="email" name="email" autoComplete="email" required />
      <SubmitButton pendingLabel="Requesting…">Request recovery link</SubmitButton>
    </form>
    <Link className="mt-6 inline-block underline" href="/login">Back to sign in</Link>
  </div>;
}
