import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/workspace/page-header";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { CAMPAIGN_LABELS, CAMPAIGN_LIMIT, listCallCampaigns, listCampaignLeads } from "@/lib/data/campaigns";
import { listEmployees } from "@/lib/data/employees";
import { formatDate } from "@/lib/format";
import { createCampaignAction } from "./actions";

export const metadata: Metadata = { title: "Campaigns" };
export const dynamic = "force-dynamic";

const errors: Record<string, string> = {
  permission: "Only workspace owners and admins can manage campaigns.",
  invalid: `Choose an employee, enter a name and opening, and select between 1 and ${CAMPAIGN_LIMIT} contacts.`,
  ineligible: "The employee or one of the selected contacts is no longer eligible. Review the current list.",
  unavailable: "The campaign could not be saved. Check workspace setup and try again.",
};

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const context = await requireOrganizationContext();
  if (!canManageOrganization(context.role)) {
    return <><PageHeader title="Campaigns" /><p className="panel p-5 text-muted">Only workspace owners and admins can view campaigns.</p></>;
  }
  const { error } = await searchParams;
  const { supabase, activeOrganization: { id } } = context;
  const [campaigns, leads, employees] = await Promise.all([
    listCallCampaigns(supabase, id), listCampaignLeads(supabase, id, { eligible: true }), listEmployees(supabase, id),
  ]);
  const active = employees.filter((employee) => employee.status === "active");
  const message = typeof error === "string" && Object.hasOwn(errors, error) ? errors[error] : undefined;

  return (
    <>
      <PageHeader title="Campaigns" description="Review the opening and recipient list, then check who is eligible in a rehearsal. Rehearsals place zero calls."
        actions={<Link href="/leads" className="btn btn-ghost">Manage leads</Link>} />
      {message && <p role="alert" className="notice notice-error mb-4">{message}</p>}
      {campaigns.error || leads.error ? (
        <p role="alert" className="notice notice-error">Campaign records are unavailable. Check that the leads and campaigns migration has been applied.</p>
      ) : (
        <div className="grid gap-6 xl:grid-cols-2">
          <section aria-labelledby="create-heading" className="panel h-fit p-5">
            <h2 id="create-heading" className="mb-4 font-medium">Create a campaign draft</h2>
            {!active.length || !leads.data.length ? (
              <p className="text-sm text-muted">A draft requires an active employee and a lead with recorded phone consent.</p>
            ) : (
              <form action={createCampaignAction} className="grid gap-4">
                <input type="hidden" name="id" value={randomUUID()} />
                <label><span className="field-label">Campaign name</span><input name="name" className="input mt-1" required minLength={2} maxLength={80} /></label>
                <div><label htmlFor="campaign-employee" className="field-label">Employee</label><select id="campaign-employee" name="employee" className="input mt-1" required defaultValue="">
                  <option value="" disabled>Select an employee</option>
                  {active.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
                </select></div>
                <label><span className="field-label">Opening script</span><textarea name="opening" className="input mt-1 min-h-24" required minLength={10} maxLength={400}
                  placeholder="Introduce your business, explain why you’re calling, and ask whether it’s a good time." /></label>
                <fieldset className="min-w-0">
                  <legend className="field-label">Recipients</legend>
                  <p className="mb-2 text-xs text-muted">Choose up to {CAMPAIGN_LIMIT} from the most recent contacts with recorded consent.</p>
                  <ul className="max-h-64 divide-y divide-line overflow-y-auto rounded-lg border border-line">
                    {leads.data.map((lead) => <li key={lead.id}>
                      <label className="flex cursor-pointer items-center gap-3 p-3">
                        <input name="leads" type="checkbox" value={lead.id} />
                        <span className="min-w-0 break-words text-sm">{lead.name}<span className="ml-2 font-mono text-xs text-muted">{lead.phone}</span></span>
                      </label>
                    </li>)}
                  </ul>
                </fieldset>
                <SubmitButton pendingLabel="Saving draft…">Create draft</SubmitButton>
              </form>
            )}
          </section>
          <section aria-labelledby="campaign-list">
            <h2 id="campaign-list" className="mb-3 font-medium">Campaign history</h2>
            {campaigns.data.length ? <ul className="space-y-3">
              {campaigns.data.map((campaign) => <li key={campaign.id} className="panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/campaigns/${campaign.id}`} className="min-w-0 break-words font-medium hover:underline">{campaign.name}</Link>
                  <span className="badge">{CAMPAIGN_LABELS[campaign.status]}</span>
                </div>
                <p className="mt-2 text-sm text-muted">{campaign.ai_employees?.name ?? "Employee"} · {formatDate(campaign.created_at)}</p>
              </li>)}
            </ul> : <p className="panel p-5 text-muted">No campaign drafts yet.</p>}
          </section>
        </div>
      )}
    </>
  );
}
