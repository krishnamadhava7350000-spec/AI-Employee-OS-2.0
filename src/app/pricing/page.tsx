import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site/chrome";
import { getSupabaseEnvStatus } from "@/lib/env";
import { PLAN_COMPARISON_ROWS, PLATFORM_PLANS } from "@/lib/plans";
import "../site.css";

export const metadata: Metadata = {
  title: "Plans & Pricing",
  description:
    "Compare AI Employee OS sandbox rehearsal, metered token & voice pricing drafts in INR, and gated Phone & WhatsApp rollouts with zero hidden auto-spend.",
};

export default function PublicPricingPage() {
  const { configured } = getSupabaseEnvStatus();

  return (
    <div className="public-site">
      {!configured && (
        <div className="site-setup">
          <div className="site-shell">
            <span>Connect Supabase to enable sign-in.</span>
            <Link href="/setup">Open setup <span aria-hidden="true">↗</span></Link>
          </div>
        </div>
      )}

      <SiteHeader />

      <main>
        <section className="site-section">
          <div className="site-shell">
            <div className="site-section-header">
              <div>
                <p className="eyebrow" style={{ color: "var(--site-teal)", marginBottom: ".75rem" }}>
                  Plans &amp; metered billing
                </p>
                <h1 className="site-page-title">Transparent plans with zero hidden auto-spend.</h1>
              </div>
              <p>
                Start building and testing AI receptionists in sandbox mode with no credit card required. Turn on live metered usage or Phone &amp; WhatsApp channels only when the workspace owner approves.
              </p>
            </div>

            <div className="site-pricing-grid">
              {PLATFORM_PLANS.map((plan) => (
                <article key={plan.id}>
                  <span className="site-plan-tag">{plan.badge}</span>
                  <h2>{plan.name}</h2>
                  <p className="site-plan-price">{plan.priceLabel}</p>
                  <p className="site-plan-sub">{plan.billingNote}</p>
                  <p>{plan.summary}</p>
                  <ul>
                    {plan.details.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  <Link href={plan.publicCta.href} className="site-button site-plan-cta">
                    {plan.publicCta.label} <span aria-hidden="true">↗</span>
                  </Link>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="site-section site-section-tint" aria-labelledby="compare-title">
          <div className="site-shell">
            <div className="site-section-header">
              <h2 id="compare-title">What is included at every stage.</h2>
              <p>Every workspace starts with multi-tenant Postgres RLS, knowledge scoping, and human confirmations built in.</p>
            </div>
            <div className="site-table-wrap">
              <table className="site-compare-table">
                <thead>
                  <tr>
                    <th scope="col">Capability</th>
                    <th scope="col">Workspace &amp; Playground</th>
                    <th scope="col">Usage &amp; Customer Pricing</th>
                    <th scope="col">Phone &amp; WhatsApp Rollout</th>
                  </tr>
                </thead>
                <tbody>
                  {PLAN_COMPARISON_ROWS.map((row) => (
                    <tr key={row.capability}>
                      <th scope="row">{row.capability}</th>
                      <td>{row.sandbox}</td>
                      <td>{row.metered}</td>
                      <td>{row.voiceWhatsapp}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="site-section site-section-cta" aria-labelledby="pricing-cta-title">
          <div className="site-shell site-cta">
            <div>
              <h2 id="pricing-cta-title">Test an employee before committing spend.</h2>
              <p>Create a workspace in seconds, upload a knowledge document, and rehearse replies in the private Playground.</p>
            </div>
            <div className="site-cta-actions">
              <Link href="/signup" className="site-button">Create an employee <span aria-hidden="true">↗</span></Link>
              <Link href="/login?next=%2Fbilling%2Fplans" className="site-text-link">Sign in to Billing &amp; plans</Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
