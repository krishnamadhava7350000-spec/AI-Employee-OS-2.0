import Link from "next/link";
import { Logo } from "@/components/logo";
import { WorkloomDemo } from "@/components/site/workloom-demo";
import { getSupabaseEnvStatus } from "@/lib/env";
import "./site.css";

const STAGES = [
  {
    name: "Intake",
    detail: "A form, a call, a chat message or an approved webhook arrives and is scoped to one workspace.",
  },
  {
    name: "Policy gate",
    detail: "Consent, calling windows, permissions and budgets are checked before the employee is allowed to act.",
  },
  {
    name: "Tool verification",
    detail: "The employee performs the action, then reads the result back. Anything unconfirmed is reported as unconfirmed.",
  },
  {
    name: "Receipt",
    detail: "The outcome is written down with the checks that passed, the sources used and who approved it.",
  },
];

const CHANNELS = [
  { name: "Web chat & widget", detail: "Share an employee’s chat link or embed it on an approved site, answered only from knowledge you have published." },
  { name: "Browser voice", detail: "Dictation and spoken replies inside the private Playground, with a transcript for every turn." },
  { name: "Phone & WhatsApp", detail: "Rehearse calls and review drafted follow-ups now. Live delivery is switched on only after a provider is connected." },
];

const CONTROL = [
  { name: "Tenant isolation", detail: "Every row is scoped to one workspace, and row-level security is enabled on every table in the database." },
  { name: "Approval before action", detail: "Actions that change something wait for a person to confirm them. The confirmation is part of the record." },
  { name: "Honest states", detail: "Queued, running, awaiting approval, failed, uncertain and cancelled are shown as different things. A pending action is never drawn as a success." },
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

      <header className="site-header">
        <div className="site-shell">
          <Logo />
          <nav className="site-nav" aria-label="Product">
            <a href="#how">How work moves</a>
            <a href="#channels">Channels</a>
            <a href="#control">Control</a>
          </nav>
          <div className="site-header-actions">
            <Link href="/login">Sign in</Link>
            <Link className="site-button" href="/signup">Create an employee <span aria-hidden="true">↗</span></Link>
          </div>
        </div>
      </header>

      <main>
        <section className="site-shell site-hero" aria-labelledby="site-title">
          <div className="site-hero-copy">
            <p className="site-label"><span aria-hidden="true" /> AI employees for calls, chat and follow-up</p>
            <h1 id="site-title">Work flows. <em>Outcomes stay.</em></h1>
            <p className="site-intro">
              Set up an AI employee that answers from your documents, asks before it acts,
              and leaves a receipt your team can check — on web chat, browser voice, phone and WhatsApp.
            </p>
            <div className="site-hero-actions">
              <Link href="/signup" className="site-button">Create an employee <span aria-hidden="true">↗</span></Link>
              <a href="#demo" className="site-text-link">Explore the demo <span aria-hidden="true">↓</span></a>
            </div>
            <ul className="site-facts">
              <li>Row-level security on every table</li>
              <li>Approvals before actions</li>
              <li>Receipts with evidence</li>
            </ul>
          </div>
          <WorkloomDemo />
        </section>

        <section id="how" className="site-section" aria-labelledby="how-title">
          <div className="site-shell">
            <div className="site-section-header">
              <h2 id="how-title">Every job takes the same four steps.</h2>
              <p>Nothing is marked done because the employee said so. Work becomes an outcome only when a system confirms it.</p>
            </div>
            <ol className="site-stages">
              {STAGES.map((stage, index) => (
                <li key={stage.name}>
                  <span className="site-stage-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                  <h3>{stage.name}</h3>
                  <p>{stage.detail}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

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

        <section className="site-section" aria-labelledby="receipt-title">
          <div className="site-shell site-receipt-block">
            <div className="site-section-header">
              <h2 id="receipt-title">A receipt you can argue with.</h2>
              <p>Every finished job keeps the evidence behind it, so a teammate can check the work instead of trusting a summary.</p>
            </div>
            <article className="site-receipt-card" aria-label="Sample receipt">
              <header>
                <span className="site-receipt-chip">Sample receipt</span>
                <span className="site-receipt-id">RC-2291</span>
              </header>
              <dl>
                <div><dt>Employee</dt><dd>Front desk · version 4</dd></div>
                <div><dt>Request</dt><dd>“Book the 10:00 slot we talked about.”</dd></div>
                <div><dt>Checks</dt><dd>Consent on file · calling window ok · approval given</dd></div>
                <div><dt>Tool calls</dt><dd>Calendar free/busy read · booking created · booking re-read</dd></div>
                <div><dt>Sources</dt><dd>Booking policy §2 · service hours table</dd></div>
                <div><dt>Result</dt><dd className="site-receipt-ok">Booked · confirmed by the calendar · 10:00 IST</dd></div>
              </dl>
            </article>
          </div>
        </section>

        <section id="control" className="site-section site-section-ink" aria-labelledby="control-title">
          <div className="site-shell">
            <div className="site-section-header">
              <h2 id="control-title">Built to be supervised, not trusted blindly.</h2>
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
            <Link href="/setup">Setup</Link>
            <Link href="/api/health">Health</Link>
            <Link href="/login">Sign in</Link>
          </div>
        </div>
        <div className="site-shell">
          <p className="site-fineprint">
            Demo sequences on this page are synthetic. No calls are placed and no customer records are used.
          </p>
        </div>
      </footer>
    </div>
  );
}
