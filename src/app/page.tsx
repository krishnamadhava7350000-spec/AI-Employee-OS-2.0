import Link from "next/link";
import { Logo } from "@/components/logo";
import { getSupabaseEnvStatus } from "@/lib/env";

const LIFECYCLE = [
  ["COLLECT", "Gather intent, context and required fields."],
  ["VALIDATE", "Schema-check input and resolve approved entities."],
  ["AUTHORIZE", "Evaluate policy, role and tool permission."],
  ["CONFIRM", "Require explicit confirmation for sensitive work."],
  ["EXECUTE", "Call the provider with idempotency where supported."],
  ["VERIFY", "Reconcile with the authoritative system."],
  ["PERSIST", "Store the verified outcome with audit context."],
  ["RESPOND", "Report only what verification proved."],
] as const;

const PIPELINE = LIFECYCLE.map(([step]) => step);

const FEATURES = [
  {
    tag: "Architecture",
    title: "One brain, no side doors",
    body: "Web chat, browser voice, phone and messaging all route through the same identity, knowledge, policy and tool authorization path. Channels do not invent their own logic.",
  },
  {
    tag: "Security",
    title: "Tenant isolation in the database",
    body: "Postgres row-level security backs every read and write, with server-side membership guards in front. A guessed organization id returns nothing, not someone else’s data.",
  },
  {
    tag: "Reliability",
    title: "Verified, not assumed",
    body: "A model response is never proof that an external action succeeded. Outcomes reconcile against the source system; ambiguous results stay uncertain and visible.",
  },
  {
    tag: "Cost control",
    title: "Provider discipline",
    body: "Model, speech, telephony and messaging adapters are registered explicitly. Nothing activates a paid fallback automatically when a free tier runs out.",
  },
] as const;

const ROADMAP = [
  {
    phase: "Phases 1–6",
    title: "Governed core",
    status: "In this build",
    active: true,
    items: [
      "Organizations, auth, tenant RLS and grants",
      "AI employees with scoped knowledge retrieval",
      "One Brain with verified action lifecycle",
      "Public web chat, widget and security controls",
    ],
  },
  {
    phase: "Phases 7–9",
    title: "Voice and messaging",
    status: "Planned",
    active: false,
    items: [
      "Real-time browser voice",
      "Inbound phone channel with verified webhooks",
      "WhatsApp on the official API",
    ],
  },
  {
    phase: "Phases 10–14",
    title: "Tools and launch",
    status: "Planned",
    active: false,
    items: [
      "Bookings, CRM and lead workflows",
      "Analytics, quotas and billing",
      "Hardening, retention and launch gates",
    ],
  },
] as const;

function PipelineCard() {
  return (
    <div className="relative">
      <div
        className="absolute -inset-6 -z-10 rounded-[2rem] opacity-70 blur-2xl"
        style={{
          background:
            "radial-gradient(circle at 60% 20%, rgba(201,242,107,0.13), transparent 65%)",
        }}
        aria-hidden="true"
      />
      <div className="panel overflow-hidden shadow-[0_40px_90px_-45px_rgba(0,0,0,0.95)]">
        <div className="panel-head">
          <span className="eyebrow">Action lifecycle</span>
          <span className="badge badge-accent">Governed</span>
        </div>
        <div className="p-5">
          <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-faint">
            Request
          </p>
          <p className="mt-1.5 text-[14px] leading-snug">
            “Book the 10:00 consult for Priya.”
          </p>

          <div className="mt-5 grid grid-cols-4 gap-1.5">
            {PIPELINE.map((step) => (
              <div
                key={step}
                className={
                  step === "VERIFY"
                    ? "rounded-md border border-accent/40 bg-accent/10 px-1.5 py-2 text-center font-mono text-[8.5px] tracking-[0.06em] text-accent"
                    : "rounded-md border border-line bg-[#0a0c0e] px-1.5 py-2 text-center font-mono text-[8.5px] tracking-[0.06em] text-faint"
                }
              >
                {step}
              </div>
            ))}
          </div>

          <div className="mt-5 rounded-lg border border-line bg-[#0a0c0e] p-4">
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-faint">
                Result
              </span>
              <span className="badge badge-accent">Verified</span>
            </div>
            <p className="mt-2 text-[13px]">
              Provider receipt matched. Booking persisted with audit context.
            </p>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-faint">
              A timeout would stay{" "}
              <span className="text-[#f7c896]">uncertain</span> — never a blind
              retry.
            </p>
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-line pt-3">
            <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-faint">
              Reference model
            </span>
            <div className="flex items-center gap-3 font-mono text-[9px] uppercase tracking-[0.08em] text-muted">
              <span>Web</span>
              <span>Voice</span>
              <span>Phone</span>
              <span className="text-faint/60">WhatsApp</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  const env = getSupabaseEnvStatus();

  return (
    <div className="min-h-screen">
      {!env.configured && (
        <div className="border-b border-[#2a3016] bg-[#12160a]">
          <div className="shell flex flex-wrap items-center justify-between gap-3 py-2.5 text-[12px]">
            <span className="text-[#d6e8a8]">
              <span className="mr-2 font-mono text-[9px] uppercase tracking-[0.14em] text-accent">
                Setup required
              </span>
              Supabase is not connected in this environment.
            </span>
            <Link
              href="/setup"
              className="font-mono text-[10px] uppercase tracking-[0.12em] text-accent hover:underline"
            >
              Open setup →
            </Link>
          </div>
        </div>
      )}

      <header className="landing-nav">
        <div className="shell flex h-[62px] items-center justify-between gap-4">
          <Logo />
          <nav className="hidden items-center gap-7 md:flex">
            <a
              href="#architecture"
              className="text-[12.5px] text-muted transition-colors hover:text-ink"
            >
              Architecture
            </a>
            <a
              href="#lifecycle"
              className="text-[12.5px] text-muted transition-colors hover:text-ink"
            >
              Lifecycle
            </a>
            <a
              href="#roadmap"
              className="text-[12.5px] text-muted transition-colors hover:text-ink"
            >
              Roadmap
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="btn btn-ghost btn-sm">
              Sign in
            </Link>
            <Link href="/signup" className="btn btn-primary btn-sm">
              Create workspace
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden border-b border-line">
          <div
            className="grid-surface pointer-events-none absolute inset-0 opacity-60"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-[340px]"
            style={{
              background:
                "radial-gradient(ellipse at 25% 0%, rgba(201,242,107,0.09), transparent 65%)",
            }}
            aria-hidden="true"
          />
          <div className="shell relative grid gap-14 py-16 lg:grid-cols-[1.08fr_0.92fr] lg:items-center lg:py-24">
            <div>
              <div className="mb-6 inline-flex items-center gap-2.5 rounded-full border border-line bg-raised/80 px-3.5 py-1.5">
                <span className="status-dot" />
                <span className="eyebrow text-[9.5px]">
                  Core build · Phases 1–6 of 14
                </span>
              </div>
              <h1 className="hero-title max-w-[650px]">
                An AI employee that{" "}
                <em>knows the business</em> — and its limits.
              </h1>
              <p className="mt-6 max-w-[535px] text-[14.5px] leading-[1.7] text-muted">
                One governed brain for web chat, voice, phone and messaging. It
                grounds answers in approved knowledge, gates actions behind
                policy, and never claims success before the source system
                confirms it.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link href="/signup" className="btn btn-primary">
                  Create your workspace
                </Link>
                <Link href="/login" className="btn btn-ghost">
                  Sign in
                </Link>
              </div>

              <dl className="mt-10 grid max-w-[540px] grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-3">
                {[
                  ["Isolation", "Postgres RLS"],
                  ["Auth", "Supabase + server checks"],
                  ["Providers", "Explicit adapter"],
                ].map(([label, value]) => (
                  <div key={label} className="bg-raised px-4 py-3">
                    <dt className="eyebrow text-[8.5px]">{label}</dt>
                    <dd className="mt-1.5 text-[11.5px] text-ink">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <PipelineCard />
          </div>
        </section>

        <section id="architecture" className="border-b border-line py-20">
          <div className="shell">
            <div className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-end">
              <div>
                <p className="eyebrow">Architecture principles</p>
                <h2 className="mt-4 max-w-[430px] text-[30px] font-medium leading-[1.1] tracking-[-0.03em] sm:text-[36px]">
                  Safety is structural, not a prompt.
                </h2>
              </div>
              <p className="max-w-[500px] text-[13.5px] leading-[1.7] text-muted lg:justify-self-end">
                The model can propose. It cannot override policy, permissions or
                tool authorization. Every tenant read and write is checked on the
                server, and every external side effect has a reconciliation plan.
              </p>
            </div>

            <div className="mt-10 grid gap-3 sm:grid-cols-2">
              {FEATURES.map((feature) => (
                <article
                  key={feature.title}
                  className="panel p-6 transition-colors hover:border-line-strong"
                >
                  <span className="eyebrow text-[9px]">{feature.tag}</span>
                  <h3 className="mt-3 text-[16px] font-medium tracking-[-0.01em]">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-[12.5px] leading-[1.65] text-muted">
                    {feature.body}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="lifecycle" className="border-b border-line py-20">
          <div className="shell grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
            <div>
              <p className="eyebrow">The safe action lifecycle</p>
              <h2 className="mt-4 max-w-[360px] text-[30px] font-medium leading-[1.1] tracking-[-0.03em] sm:text-[36px]">
                Eight gates between a request and a side effect.
              </h2>
              <p className="mt-5 max-w-[380px] text-[13.5px] leading-[1.7] text-muted">
                Sensitive operations move through one sequence. Execution is not
                success, and an unverifiable outcome is not a failure to retry
                silently.
              </p>
            </div>

            <ol className="grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2">
              {LIFECYCLE.map(([step, description], index) => (
                <li key={step} className="bg-raised p-5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-mono text-[10px] tracking-[0.12em] text-accent">
                      {step}
                    </span>
                    <span className="font-mono text-[10px] text-faint">
                      0{index + 1}
                    </span>
                  </div>
                  <p className="mt-2.5 text-[12px] leading-[1.6] text-muted">
                    {description}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="roadmap" className="border-b border-line py-20">
          <div className="shell">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <p className="eyebrow">Roadmap</p>
                <h2 className="mt-4 text-[30px] font-medium leading-[1.1] tracking-[-0.03em] sm:text-[36px]">
                  Built in gated phases.
                </h2>
              </div>
              <p className="max-w-[330px] text-[12px] leading-relaxed text-faint">
                A greenfield build. Only Phases 1–6 are claimed as implemented;
                everything else is planned until verified in a repository.
              </p>
            </div>

            <div className="mt-10 grid gap-3 md:grid-cols-3">
              {ROADMAP.map((group) => (
                <article
                  key={group.phase}
                  className={
                    group.active
                      ? "panel border-accent/30 bg-[#0e1109] p-6"
                      : "panel p-6"
                  }
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="eyebrow text-[9px]">{group.phase}</span>
                    <span
                      className={
                        group.active ? "badge badge-accent" : "badge"
                      }
                    >
                      {group.status}
                    </span>
                  </div>
                  <h3 className="mt-3 text-[16px] font-medium">
                    {group.title}
                  </h3>
                  <ul className="mt-4 space-y-2.5">
                    {group.items.map((item) => (
                      <li
                        key={item}
                        className="flex gap-2.5 text-[12px] leading-snug text-muted"
                      >
                        <span
                          className={
                            group.active
                              ? "mt-[6px] h-1 w-1 shrink-0 rounded-full bg-accent"
                              : "mt-[6px] h-1 w-1 shrink-0 rounded-full bg-faint/60"
                          }
                          aria-hidden="true"
                        />
                        {item}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="py-20">
          <div className="shell">
            <div className="relative overflow-hidden rounded-[1.4rem] border border-line bg-raised p-8 sm:p-12">
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "radial-gradient(ellipse at 85% 0%, rgba(201,242,107,0.1), transparent 55%)",
                }}
                aria-hidden="true"
              />
              <div className="relative max-w-[560px]">
                <p className="eyebrow">Start with a solid foundation</p>
                <h2 className="mt-4 text-[32px] font-medium leading-[1.05] tracking-[-0.035em] sm:text-[40px]">
                  Your first workspace is one form away.
                </h2>
                <p className="mt-4 text-[13.5px] leading-[1.7] text-muted">
                  Create an organization, get owner access, and see the tenant
                  boundary enforced at the database layer from the first request.
                </p>
                <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <Link href="/signup" className="btn btn-primary">
                    Create workspace
                  </Link>
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-faint">
                    No card · no paid provider enabled
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line py-10">
        <div className="shell flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-3">
            <Logo />
            <p className="max-w-[330px] text-[11.5px] leading-relaxed text-faint">
              A governed AI employee platform. Core build — Phases 1–6 of 14.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[11.5px] text-muted">
            <Link href="/setup" className="hover:text-ink">
              Setup
            </Link>
            <Link href="/login" className="hover:text-ink">
              Sign in
            </Link>
            <Link href="/api/health" className="hover:text-ink">
              Health
            </Link>
            <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-faint">
              2026 · v0.1
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
