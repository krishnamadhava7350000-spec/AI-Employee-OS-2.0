import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site/chrome";
import { WorkloomDemo } from "@/components/site/workloom-demo";
import { getSupabaseEnvStatus } from "@/lib/env";
import { PLATFORM_PLANS } from "@/lib/plans";
import "./site.css";

const CHANNELS = [
  { name: "Web chat & widget", detail: "Share an employee’s chat link or embed it on an approved site, answered only from knowledge you have published." },
  { name: "Browser voice", detail: "Dictation and spoken replies inside the private Playground, with a transcript for every turn." },
  { name: "Phone & WhatsApp", detail: "Rehearse calls and review drafted follow-ups now. Live delivery is switched on only after a provider is connected." },
];

const CONTROL = [
  { name: "Tenant isolation", detail: "Postgres row-level security limits access to workspace records based on membership and roles." },
  { name: "Approval before action", detail: "Actions that change something wait for a person to confirm them. The confirmation is part of the record." },
  { name: "Honest states", detail: "The action record distinguishes pending approval, verified completion, failure and uncertain outcomes." },
  { name: "Audit trail", detail: "Calls, handoffs and record changes leave an auditable event with a timestamp you can read back." },
];

export default function LandingPage() {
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

      <SiteHeader onHome />

      <main>
        <WorkloomDemo>
          <div className="site-hero-copy">
            <p className="site-label">AI Receptionist · Voice, Web &amp; WhatsApp</p>
            <h1 id="site-title">Work in.<br /><em>Proof out.</em></h1>
            <p className="site-intro">
              Deploy 24/7 AI employees for customer web chat, phone calls, and
              appointment booking — grounded in your docs, approved by your
              team, with verified receipts.
            </p>
            <div className="site-hero-actions">
              <Link href="/signup" className="site-button">Create an employee <span aria-hidden="true">↗</span></Link>
              <a href="#demo-controls" className="site-text-link">Run a sample job <span aria-hidden="true">↓</span></a>
            </div>
          </div>
        </WorkloomDemo>

        <section id="channels" className="site-section site-section-tint" aria-labelledby="channels-title">
          <div className="site-shell">
            <div className="site-section-header">
              <h2 id="channels-title">One employee, every channel you use.</h2>
              <p>The same approved knowledge and the same rules apply wherever the conversation happens.</p>
            </div>
            <div className="site-channel-grid">
              {CHANNELS.map((channel) => (
                <article key={channel.name}>
                  <h3>{channel.name}</h3>
                  <p>{channel.detail}</p>
                </article>
              ))}
            </div>
            <p className="site-fineprint">
              Phone and WhatsApp run in rehearsal mode until a carrier and messaging provider are connected to the workspace.
            </p>
          </div>
        </section>

        <section id="control" className="site-section site-section-ink" aria-labelledby="control-title">
          <div className="site-shell">
            <div className="site-section-header">
              <h2 id="control-title">Your team stays in control.</h2>
              <p>You keep the workspace, the data and the final say on anything that changes a record.</p>
            </div>
            <div className="site-control-grid">
              {CONTROL.map((item) => (
                <article key={item.name}>
                  <h3>{item.name}</h3>
                  <p>{item.detail}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="site-section site-section-tint" aria-labelledby="pricing-title">
          <div className="site-shell">
            <div className="site-section-header">
              <h2 id="pricing-title">Clear plans, metered only after owner approval.</h2>
              <p>Start in sandbox mode with no card required. Compare plan stages below or open the full plans matrix anytime.</p>
            </div>
            <div className="site-pricing-grid">
              {PLATFORM_PLANS.map((plan) => (
                <article key={plan.id}>
                  <span className="site-plan-tag">{plan.badge}</span>
                  <h3>{plan.name}</h3>
                  <p className="site-plan-price">{plan.priceLabel}</p>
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
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="site-fineprint" style={{ margin: 0 }}>
                Live public SaaS tiers are not billed automatically. Workspace owners manage INR pricing drafts and review metered provider charges inside Billing after sign-in.
              </p>
              <Link href="/pricing" className="site-text-link">Compare full plan matrix <span aria-hidden="true">↗</span></Link>
            </div>
          </div>
        </section>

        <section className="site-section site-section-cta" aria-labelledby="cta-title">
          <div className="site-shell site-cta">
            <div>
              <h2 id="cta-title">Start with one employee and one job.</h2>
              <p>Give it the knowledge it needs, watch it work in the Playground, then decide what it is allowed to do.</p>
            </div>
            <div className="site-cta-actions">
              <Link href="/signup" className="site-button">Create an employee <span aria-hidden="true">↗</span></Link>
              <Link href="/login" className="site-text-link">Sign in</Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
