"use client";

import { useActionState } from "react";
import { inviteMemberAction, type InviteActionState } from "@/app/(workspace)/team/actions";
import { SubmitButton } from "@/components/submit-button";

const initialState: InviteActionState = {};

const EMAIL_STATUS_MESSAGES: Record<NonNullable<InviteActionState["emailStatus"]>, string> = {
  sent: "Invitation email sent through the workspace email service. You can still copy the link below.",
  not_configured:
    "Email delivery is not configured on this server. Share this link privately instead.",
  already_registered:
    "This email already has an account, so no invite email was sent. Share this link privately instead.",
  rate_limited:
    "Email sending is rate limited right now. Share this link privately instead.",
  failed: "The invitation email could not be sent. Share this link privately instead.",
};

export function TeamInviteForm({ organizationId }: { organizationId: string }) {
  const [state, action] = useActionState(inviteMemberAction, initialState);

  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="text-[13.5px] font-medium">Invite teammate</h2>
        <span className="badge">Owner only</span>
      </div>
      <div className="space-y-4 p-5">
        <p className="text-xs leading-relaxed text-muted">
          Create a single-use invitation token bound to the invited email address. Tokens expire after 7 days
          and only the signed-in recipient email can accept them. If email delivery is configured, the invite
          is sent automatically; a copyable link is always shown once.
        </p>

        {state.error && (
          <div className="notice notice-error" role="alert">
            {state.error}
          </div>
        )}

        {state.token && (
          <div
            className={`notice flex-col items-start gap-2 ${state.emailStatus === "sent" ? "notice-success" : ""}`}
            role="status"
          >
            <span className="font-medium">
              Invitation created for {state.invitedEmail} ({state.invitedRole}).
            </span>
            <span className="text-xs text-muted">
              {EMAIL_STATUS_MESSAGES[state.emailStatus ?? "failed"]}
            </span>
            {state.inviteUrl && (
              <>
                <span className="text-xs text-muted">Invitation link:</span>
                <code className="w-full break-all rounded-lg border border-line bg-field px-3 py-2 font-mono text-[11px] select-all">
                  {state.inviteUrl}
                </code>
              </>
            )}
            <details className="w-full text-xs text-muted">
              <summary className="cursor-pointer select-none">Show invitation token</summary>
              <code className="mt-2 block w-full break-all rounded-lg border border-line bg-field px-3 py-2 font-mono text-[11px] select-all">
                {state.token}
              </code>
            </details>
          </div>
        )}

        <form action={action} className="grid gap-3 sm:grid-cols-[1.5fr_0.75fr_auto] sm:items-end">
          <input type="hidden" name="organizationId" value={organizationId} />
          <div>
            <label className="field-label" htmlFor="invite-email">
              Work email
            </label>
            <input
              id="invite-email"
              name="email"
              type="email"
              className="input"
              placeholder="teammate@company.com"
              required
              maxLength={320}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="invite-role">
              Role
            </label>
            <select id="invite-role" name="role" defaultValue="member" className="input">
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <SubmitButton className="btn btn-primary btn-sm" pendingLabel="Sending…">
            Send invite
          </SubmitButton>
        </form>
      </div>
    </section>
  );
}
