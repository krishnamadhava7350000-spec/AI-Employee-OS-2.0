import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/workspace/page-header";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { CAMPAIGN_LABELS, campaignLeadEligible, findCallCampaign, listCallRecipients } from "@/lib/data/campaigns";
import { formatDate } from "@/lib/format";
import { transitionCampaignAction } from "../actions";

export const metadata: Metadata = { title: "Campaign review" };
export const dynamic = "force-dynamic";

const errors: Record<string, string> = {
  review: "Confirm that you reviewed the opening and recipient list before approving.",
  ineligible: "This campaign changed, its employee is inactive, or a recipient has lost eligibility. Review the current details.",
  unavailable: "The campaign update did not complete. Reload to check its current status.",
};

export default async function CampaignReviewPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const context = await requireOrganizationContext();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !canManageOrganization(context.role)) notFound();

  const { supabase, activeOrganization: { id: org } } = context;
  const [campaign, recipients, { error }] = await Promise.all([
    findCallCampaign(supabase, org, id.data), listCallRecipients(supabase, org, id.data), searchParams,
  ]);
  if (campaign.error || recipients.error) {
    return <><PageHeader title="Campaign review" /><p role="alert" className="notice notice-error">Campaign records are unavailable.</p></>;
  }
  if (!campaign.data) notFound();

  const { name, opening, status, ai_employees, approved_at, finished_at } = campaign.data;
  const editable = status === "draft" || status === "approved";
  const eligibleCount = recipients.data.filter((recipient) => recipient.outcome === "eligible").length;
  const skippedCount = recipients.data.filter((recipient) => recipient.outcome === "skipped").length;
  const message = typeof error === "string" && Object.hasOwn(errors, error) ? errors[error] : undefined;

  return (
    <>
      <PageHeader title={name} description={ai_employees?.name ? `Assigned employee · ${ai_employees.name}` : undefined}
        actions={<Link href="/campaigns" className="btn btn-ghost">Back to campaigns</Link>} />
      {message && <p role="alert" className="notice notice-error mb-4">{message}</p>}
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="panel h-fit p-5">
          <span className="badge">{CAMPAIGN_LABELS[status]}</span>
          <h2 className="mb-2 mt-4 font-medium">Opening script</h2>
          <p className="whitespace-pre-wrap break-words text-sm text-muted">{opening}</p>
          {approved_at && <p className="mt-3 text-xs text-muted">Approved {formatDate(approved_at)}</p>}
          {status === "rehearsed" && finished_at && <p role="status" className="mt-3 text-sm">Rehearsed {formatDate(finished_at)} · Zero calls placed</p>}
          {editable && <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-line pt-4">
            <form action={transitionCampaignAction} className="grid gap-3">
              <input type="hidden" name="id" value={id.data} />
              <input type="hidden" name="step" value={status === "draft" ? "approve" : "rehearse"} />
              {status === "draft" && <label className="flex items-start gap-2 text-sm">
                <input name="reviewed" value="yes" type="checkbox" required className="mt-1" />
                I reviewed the opening and recipients for this rehearsal.
              </label>}
              <SubmitButton className="btn btn-primary justify-self-start">
                {status === "draft" ? "Approve rehearsal" : "Run rehearsal"}
              </SubmitButton>
            </form>
            <form action={transitionCampaignAction}>
              <input type="hidden" name="id" value={id.data} />
              <input type="hidden" name="step" value="cancel" />
              <SubmitButton className="btn btn-ghost">Cancel campaign</SubmitButton>
            </form>
          </div>}
        </section>
        <section className="panel p-5" aria-labelledby="recipient-heading">
          <h2 id="recipient-heading" className="font-medium">Recipients ({recipients.data.length})</h2>
          {status === "rehearsed" && <p className="mt-1 text-sm text-muted">{eligibleCount} eligible · {skippedCount} skipped</p>}
          <ul className="mt-3 divide-y divide-line">
            {recipients.data.map(({ lead_id, campaign_leads: lead, outcome, approved_consent_at }) => {
              const eligible = lead && campaignLeadEligible(lead) && (!approved_consent_at || approved_consent_at === lead.consent_at);
              let label = eligible ? "Phone consent recorded" : "Needs review";
              if (outcome === "eligible") label = "Eligible in rehearsal";
              if (outcome === "skipped") label = "Skipped in rehearsal";
              return <li key={lead_id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0 break-words text-sm">
                  <p>{lead?.name ?? "Lead unavailable"}</p>
                  {lead && <p className="font-mono text-xs text-muted">{lead.phone}</p>}
                </div>
                <span className="badge">{label}</span>
              </li>;
            })}
          </ul>
        </section>
      </div>
    </>
  );
}
