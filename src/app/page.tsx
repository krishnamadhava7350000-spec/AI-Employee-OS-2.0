import Link from "next/link";
import { Logo } from "@/components/logo";
import { WorkloomDemo } from "@/components/site/workloom-demo";
import { getSupabaseEnvStatus } from "@/lib/env";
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

const PLANS = [
  {
    badge: "Sandbox · No card required",
    name: "Workspace & Playground",
    summary: "Build employees, index approved knowledge, and test text, voice, and workflow rules inside your private workspace.",
    details: [
      "Trial credits & virtual clock in Operations studio",
      "Policy checks before publishing changes",
      "Zero automatic paid upgrades or card entry",
    ],
  },
  {
    badge: "Metered · Owner visible",
    name: "Usage & Customer Pricing",
    summary: "Track monthly token usage and draft custom INR customer rates per million tokens or call minute before preparing invoices.",
    details: [
      "Monthly settled usage ledger in Billing",
      "Per-unit INR rate calculator & invoice drafts",
      "Owner-only access protected by Postgres RLS",
    ],
  },
  {
    badge: "Gated · Explicit approval",
    name: "Phone & WhatsApp Rollout",
    summary: "Rehearse multi-channel calls with 649 trial credits per channel per month in sandbox before enabling any live carrier.",
    details: [
      "Carrier verification & opt-in gates enforced",
      "Live provider spend locked until approved",
      "Full call logs & outcome receipts kept per workspace",
    ],
  },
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

      <header className="site-header">
        <div className="site-shell">
          <Logo />
          <nav className="site-nav" aria-label="Product">
            <a href="#how">How work moves</a>
            <a href="#channels">Channels</a>
            <a href="#control">Control</a>
            <a href="#pricing">Plans &amp; pricing</a>
          </nav>
          <div className="site-header-actions">
            <a href="#pricing" className="site-mobile-plans">Plans</a>
            <Link href="/login">Sign in</Link>
            <Link className="site-button" href="/signup">Create an employee <span aria-hidden="true">↗</span></Link>
          </div>
        </div>
      </header>

      <main>
        <WorkloomDemo>
          <div className="site-hero-copy">
            <p className="site-label">AI Employee OS</p>
            <h1 id="site-title">Work in.<br /><em>Proof out.</em></h1>
            <p className="site-intro">
              Give your AI employees the knowledge to answer, the rules to act,
              and a way to show your team what happened.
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
              <p>Start in sandbox mode with no card required. Review settled usage and draft INR customer pricing inside Billing.</p>
            </div>
            <div className="site-pricing-grid">
              {PLANS.map((plan) => (
                <article key={plan.name}>
                  <span className="site-plan-tag">{plan.badge}</span>
                  <h3>{plan.name}</h3>
                  <p>{plan.summary}</p>
                  <ul>
                    {plan.details.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
            <p className="site-fineprint">
              Live public SaaS tiers are not billed automatically. Workspace owners manage INR pricing drafts and review metered provider charges inside the Billing section after sign-in.
            </p>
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

      <footer className="site-footer">
        <div className="site-shell">
          <Logo />
          <div>
            <a href="#pricing">Plans &amp; pricing</a>
            <Link href="/setup">Setup</Link>
            <Link href="/api/health">Health</Link>
            <Link href="/login">Sign in</Link>
          </div>
        </div>
        <div className="site-shell">
          <p className="site-fineprint">
            All demo sequences use synthetic data and simulated actions.
          </p>
        </div>
      </footer>
    </div>
  );
}
