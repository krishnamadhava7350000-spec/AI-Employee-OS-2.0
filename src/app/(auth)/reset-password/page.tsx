import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { updateRecoveredPassword } from "@/app/(auth)/recovery-actions";
import { SubmitButton } from "@/components/submit-button";
import { RECOVERY_COOKIE } from "@/lib/auth/recovery";

export const metadata: Metadata = { title: "Set a new password" };

export default async function ResetPassword({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!(await cookies()).has(RECOVERY_COOKIE)) redirect("/forgot-password?error=link");
  const { error } = await searchParams;
  return <div className="auth-card">
    <h1 className="text-3xl">Set a new password</h1>
    <p className="mt-3 text-sm text-muted">Use between 8 and 72 characters.</p>
    {error && <p role="alert" className="notice notice-error mt-4">Enter two matching passwords between 8 and 72 characters.</p>}
    <form action={updateRecoveredPassword} className="mt-6 space-y-4">
      <label className="field-label" htmlFor="new-password">New password</label>
      <input className="input" id="new-password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required />
      <label className="field-label" htmlFor="repeat-password">Confirm new password</label>
      <input className="input" id="repeat-password" name="confirmPassword" type="password" autoComplete="new-password" minLength={8} maxLength={72} required />
      <SubmitButton pendingLabel="Updating…">Update password</SubmitButton>
    </form>
  </div>;
}
