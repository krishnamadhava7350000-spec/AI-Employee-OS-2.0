import type { Metadata } from "next";
import Link from "next/link";
import { BillingNav } from "@/components/workspace/billing-nav";
import { PageHeader } from "@/components/workspace/page-header";
import { canManageBilling } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { PLAN_COMPARISON_ROWS, PLATFORM_PLANS } from "@/lib/plans";
import { getProviderStatus } from "@/lib/providers";

export const metadata: Metadata = { title: "Plans & tiers" };
export const dynamic = "force-dynamic";

export default async function WorkspaceBillingPlansPage() {
  const context = await requireOrganizationContext();
  if (!canManageBilling(context.role)) {
    return (
      <>
        <PageHeader title="Plans & tiers" />
        <p className="panel p-5 text-muted">Only workspace owners can view or configure billing plans.</p>
      </>
    );
  }

  const provider = getProviderStatus();

  return (
    <>
      <PageHeader
        eyebrow="Owner billing"
        title="Plans & tiers"
        description="See what is active on this workspace now, compare rollout stages, and jump straight to sandbox credits or INR customer pricing."
        actions={<Link href="/pricing" className="btn btn-sm btn-ghost">Public pricing view ↗</Link>}
      />

      <BillingNav />

      <div className="grid gap-5">
        <section className="panel p-5" aria-labelledby="active-plan-mode">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="eyebrow">Current workspace mode</p>
              <h2 id="active-plan-mode" className="mt-1 text-lg font-semibold">
                {provider.mode === "experiential" ? "Metered AI gateway active" : "Sandbox / free-first guard active"}
              </h2>
            </div>
            <span className={provider.mode === "experiential" ? "badge badge-accent" : "badge badge-warn"}>
              {provider.spendPolicy}
            </span>
          </div>
          <p className="mt-2 text-sm text-muted">{provider.detail}</p>
          <p className="mt-2 text-xs text-muted">
            Self-serve card checkout is intentionally disabled. Paid provider accounts, live phone carriers, and WhatsApp Business senders activate only with explicit owner approval.
          </p>
        </section>

        <div className="grid gap-4 lg:grid-cols-3">
          {PLATFORM_PLANS.map((plan) => (
            <section key={plan.id} className="panel flex min-w-0 flex-col p-5" aria-labelledby={`plan-${plan.id}`}>
              <span className="badge w-fit">{plan.badge}</span>
              <h2 id={`plan-${plan.id}`} className="mt-3 text-base font-semibold">{plan.name}</h2>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{plan.priceLabel}</p>
              <p className="text-xs text-muted">{plan.billingNote}</p>
              <p className="mt-3 text-sm leading-relaxed text-muted">{plan.summary}</p>
              <ul className="mt-4 space-y-2 border-t border-line pt-4 text-xs text-muted">
                {plan.details.map((item) => (
                  <li key={item} className="flex gap-2">
                    <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
              <div className="mt-auto pt-5">
                <Link href={plan.workspaceCta.href} className="btn btn-primary btn-sm w-full">
                  {plan.workspaceCta.label} <span aria-hidden="true">↗</span>
                </Link>
              </div>
            </section>
          ))}
        </div>

        <section className="panel min-w-0 p-5" aria-labelledby="workspace-plan-matrix">
          <h2 id="workspace-plan-matrix" className="mb-3 font-medium">Stage capability matrix</h2>
          <div className="overflow-x-auto">
            <table className="min-w-[40rem] w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th scope="col" className="p-2 pl-0">Capability</th>
                  <th scope="col" className="p-2">Workspace &amp; Playground</th>
                  <th scope="col" className="p-2">Usage &amp; Customer Pricing</th>
                  <th scope="col" className="p-2 pr-0">Phone &amp; WhatsApp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line border-t border-line">
                {PLAN_COMPARISON_ROWS.map((row) => (
                  <tr key={row.capability}>
                    <th scope="row" className="py-3 pr-2 font-medium">{row.capability}</th>
                    <td className="p-2 text-muted">{row.sandbox}</td>
                    <td className="p-2 text-muted">{row.metered}</td>
                    <td className="p-2 pr-0 text-muted">{row.voiceWhatsapp}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}
