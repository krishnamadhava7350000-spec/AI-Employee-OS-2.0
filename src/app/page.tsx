import Link from "next/link";
import { Logo } from "@/components/logo";
import { SwitchboardScene } from "@/components/site/switchboard-scene";
import { WorkflowExample } from "@/components/site/workflow-example";
import { getSupabaseEnvStatus } from "@/lib/env";
import "./site.css";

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
            <a href="#workflow">How it works</a>
            <a href="#channels">Channels</a>
          </nav>
          <div className="site-header-actions">
            <Link href="/login">Sign in</Link>
            <Link className="site-button" href="/signup">Create workspace <span aria-hidden="true">↗</span></Link>
          </div>
        </div>
      </header>

      <main>
        <section className="site-shell site-hero" aria-labelledby="site-title">
          <div>
            <p className="site-label"><span aria-hidden="true" /> AI employees for customer teams</p>
            <h1 id="site-title">Put your business knowledge <em>to work.</em></h1>
            <p className="site-intro">Set up an AI employee that answers from your documents, asks before taking action, and gives your team the context to follow up.</p>
            <div className="site-hero-actions">
              <Link href="/signup" className="site-button">Create a workspace <span aria-hidden="true">↗</span></Link>
              <a href="#workflow" className="site-text-link">See how it works <span aria-hidden="true">↓</span></a>
            </div>
          </div>
          <SwitchboardScene />
        </section>

        <section id="channels" className="site-shell site-channels" aria-labelledby="channel-title">
          <div className="site-section-header">
            <h2 id="channel-title">Where your employee works</h2>
            <p>Use the same approved knowledge wherever your employee handles a conversation.</p>
          </div>
          <div className="site-channel-grid">
            <article>
              <h3>Web chat &amp; widget</h3>
              <p>Share an employee’s chat link or embed it on an approved website.</p>
            </article>
            <article>
              <h3>Browser voice</h3>
              <p>Try dictation, spoken replies, and voice conversations in the private Playground.</p>
            </article>
            <article>
              <h3>Phone &amp; WhatsApp</h3>
              <p>Rehearse calls and review follow-ups. Live delivery requires a connected provider.</p>
            </article>
          </div>
        </section>

        <section id="workflow" className="site-workflow" aria-labelledby="workflow-title">
          <div className="site-shell">
            <div className="site-section-header">
              <h2 id="workflow-title">From question to outcome.</h2>
              <p>Explore how an employee handles a routine question, a request for a teammate, or a confirmed booking.</p>
            </div>
            <WorkflowExample />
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
      </footer>
    </div>
  );
}
