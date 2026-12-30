import { PageLinks } from "@/components/workspace/page-links";
import { pageNumber } from "@/lib/data/pages";
import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/workspace/page-header";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { LEAD_STAGES, listCampaignLeads, type Lead } from "@/lib/data/campaigns";
import { formatDate } from "@/lib/format";
import { createLeadAction, updateLeadAction } from "./actions";

export const metadata: Metadata = { title: "Leads" };
export const dynamic = "force-dynamic";

const errors: Record<string, string> = {
  permission: "Only workspace owners and admins can manage leads.",
  invalid: "Enter a name and a valid Indian mobile number.",
  duplicate: "A lead with that mobile number is already on this list.",
  consent: "To record consent, confirm the customer agreed and enter a reference of at least three characters.",
  stale: "This lead has changed. Review the current record before saving again.",
  unavailable: "The lead could not be saved. Check workspace setup and try again.",
};

function LeadCard({ lead }: { lead: Lead }) {
  const consent = lead.opted_out_at ? "Opted out" : lead.consent_at ? "Phone consent recorded" : "No phone consent";
  return (
    <li className="panel p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 break-words">
          <h2 className="font-medium">{lead.name}</h2>
          <p className="mt-1 font-mono text-xs text-muted">{lead.phone}</p>
        </div>
        <span className="badge">{consent}</span>
      </div>
      {lead.consent_reference && lead.consent_at && (
        <p className="mt-2 break-words text-xs text-muted">
          Consent recorded {formatDate(lead.consent_at)} · {lead.consent_reference}
        </p>
      )}
      <form action={updateLeadAction} className="mt-4 grid gap-3 border-t border-line pt-4">
        <input type="hidden" name="id" value={lead.id} />
        <input type="hidden" name="updatedAt" value={lead.updated_at} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`stage-${lead.id}`} className="field-label">Lead stage</label>
            <select id={`stage-${lead.id}`} name="stage" className="input mt-1 capitalize" defaultValue={lead.stage}>
              {LEAD_STAGES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`consent-${lead.id}`} className="field-label">Phone consent</label>
            <select id={`consent-${lead.id}`} name="permission" className="input mt-1" defaultValue="keep">
              <option value="keep">Keep current consent</option>
              <option value="grant">Record consent</option>
              <option value="withdraw">Record opt-out</option>
            </select>
          </div>
        </div>
        <label>
          <span className="field-label">Consent reference, when recording consent</span>
          <input name="reference" className="input mt-1" maxLength={200} placeholder="Form submission or conversation reference" />
        </label>
        <label className="flex items-start gap-2 text-sm text-muted">
          <input className="mt-1" name="confirmedConsent" type="checkbox" value="yes" />
          The customer agreed to receive campaign calls from this business.
        </label>
        <SubmitButton pendingLabel="Saving…" className="btn btn-ghost btn-sm justify-self-start">Save lead</SubmitButton>
      </form>
    </li>
  );
}

export default async function LeadsPage({ searchParams }: {
  searchParams: Promise<{ page?: string; q?: string; error?: string; saved?: string }>;
}) {
  const context = await requireOrganizationContext();
  if (!canManageOrganization(context.role)) {
    return <><PageHeader title="Leads" /><p className="panel p-5 text-muted">Only workspace owners and admins can view leads.</p></>;
  }

  const params = await searchParams;
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const page = pageNumber(params.page);
  const { data: leads, count, error } = await listCampaignLeads(context.supabase, context.activeOrganization.id, { search, page });
  const message = typeof params.error === "string" && Object.hasOwn(errors, params.error) ? errors[params.error] : undefined;

  return (
    <>
      <PageHeader title="Leads" description="Record Indian contacts, track progress, and manage permission for campaign calls."
        actions={<div className="flex flex-wrap gap-2"><Link href="/leads/intake" className="btn btn-primary">Lead intake</Link><Link href="/campaigns" className="btn btn-ghost">View campaigns</Link></div>} />
      {message && <p role="alert" className="notice notice-error mb-4">{message}</p>}
      {(params.saved === "created" || params.saved === "updated") && (
        <p role="status" className="notice mb-4">{params.saved === "created" ? "Lead added." : "Lead updated."}</p>
      )}
      {error ? <p role="alert" className="notice notice-error">Lead records are unavailable. Check that the leads and campaigns migration has been applied.</p> : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <form action={createLeadAction} className="panel grid h-fit gap-4 p-5">
            <h2 className="font-medium">Add a lead</h2>
            <label><span className="field-label">Name</span><input name="name" className="input mt-1" required minLength={2} maxLength={80} /></label>
            <label><span className="field-label">Indian mobile number</span><input name="phone" className="input mt-1" type="tel" placeholder="+91" required maxLength={32} /></label>
            <SubmitButton pendingLabel="Adding…">Add lead</SubmitButton>
          </form>
          <section className="min-w-0" aria-label="Lead list">
            <form method="get" action="/leads" className="filter-bar mb-4 flex flex-wrap items-end gap-2">
              <label className="min-w-40 flex-1"><span className="field-label">Find a lead by name</span><input name="q" className="input mt-1" defaultValue={search} maxLength={80} /></label>
              <button className="btn btn-ghost" type="submit">Search</button>
              {search && <Link href="/leads" className="btn btn-ghost">Clear</Link>}
            </form>
            <PageLinks path="/leads" page={page} total={count ?? 0} query={search ? "&q=" + encodeURIComponent(search) : ""} />
            {leads.length ? (
              <>
                <ul className="space-y-3">{leads.map((lead) => <LeadCard key={lead.id} lead={lead} />)}</ul>
              </>
            ) : <p className="panel p-5 text-muted">{search ? "No matching leads." : "No leads yet."}</p>}
          </section>
        </div>
      )}
    </>
  );
}
