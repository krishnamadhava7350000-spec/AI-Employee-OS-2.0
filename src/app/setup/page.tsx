import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/logo";
import { getPlatformCapabilities, getSupabaseEnvStatus } from "@/lib/env";

export const metadata: Metadata = { title: "Setup" };
export const dynamic = "force-dynamic";

const STEPS = [
  {
    title: "Create a Supabase project",
    body: "Use the free tier. No card is required for this foundation. From Authentication → URL Configuration, add the auth callback for your origin.",
    code: "http://localhost:3000/auth/callback",
  },
  {
    title: "Apply all migrations in order",
    body: "Each phase builds on the previous one, so apply the files in timestamp order. Either run supabase db push with the Supabase CLI, or paste each file into the SQL editor one at a time. Skipping a file leaves later features without their tables or policies.",
    code: "supabase/migrations/20261023120000_foundation.sql\nsupabase/migrations/20261023140000_employees.sql\nsupabase/migrations/20261023150000_knowledge.sql\nsupabase/migrations/20261023160000_brain.sql\nsupabase/migrations/20261023170000_public_chat.sql\nsupabase/migrations/20261123140000_follow_up_inbox.sql\nsupabase/migrations/20261125090000_phone_calls.sql",
  },
  {
    title: "Set three environment variables",
    body: "Copy .env.example to .env.local and fill in your project URL, publishable (anon) key and service-role key. The anon key is public by design. The service-role key is server-only and is required for public and embedded chat, Brain persistence and action execution; without it those surfaces stay disabled, while workspace sign-in still works.",
    code: "NEXT_PUBLIC_SUPABASE_URL=\nNEXT_PUBLIC_SUPABASE_ANON_KEY=\nSUPABASE_SERVICE_ROLE_KEY=",
  },
  {
    title: "Restart and create your workspace",
    body: "Restart the dev server, reload this page, then sign up. Every tenant query is checked by Postgres RLS from the first request.",
    code: "npm run dev",
  },
] as const;

export default function SetupPage() {
  const status = getSupabaseEnvStatus();
  if (status.configured) redirect("/login");
  const capabilities = getPlatformCapabilities();

  return (
    <div className="min-h-screen">
      <header className="border-b border-line">
        <div className="shell flex h-[62px] items-center justify-between">
          <Logo />
          <Link href="/" className="text-[12px] text-muted hover:text-ink">
            Back to home
          </Link>
        </div>
      </header>

      <main className="shell py-14">
        <div className="max-w-[760px]">
          <div className="flex items-center gap-2.5">
            <span className="badge badge-warn">Setup required</span>
            <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-faint">
              Local environment
            </span>
          </div>
          <h1 className="mt-5 text-[36px] font-medium leading-[1.05] tracking-[-0.04em] sm:text-[44px]">
            Connect the database before opening a workspace.
          </h1>
          <p className="mt-4 max-w-[600px] text-[13.5px] leading-[1.7] text-muted">
            The application runs without credentials, but authentication and
            tenant data stay disabled until Supabase is configured. No values
            are read from this page or sent anywhere.
          </p>

          <div className="panel mt-8 p-5">
            <p className="eyebrow text-[9px]">Environment status</p>
            {status.missing.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {status.missing.map((key) => (
                  <span key={key} className="badge">
                    {key} missing
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-[12.5px] text-[#f7c896]">
                Variables are present but invalid. Check the URL format and use
                the full publishable/anon key.
              </p>
            )}
            {!capabilities.serviceRole && (
              <p className="mt-3 border-t border-line pt-3 text-[12px] leading-[1.6] text-muted">
                <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#f7c896]">
                  Service role missing
                </span>{" "}
                — public chat, embedded sessions and Brain action execution stay
                disabled until SUPABASE_SERVICE_ROLE_KEY is set.
              </p>
            )}
          </div>

          <ol className="mt-10 space-y-3">
            {STEPS.map((step, index) => (
              <li key={step.title} className="panel p-5 sm:p-6">
                <div className="flex items-start gap-4">
                  <span className="mt-0.5 font-mono text-[10px] tracking-[0.1em] text-accent">
                    0{index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[15px] font-medium">{step.title}</h2>
                    <p className="mt-2 text-[12.5px] leading-[1.65] text-muted">
                      {step.body}
                    </p>
                    <pre className="mt-3 overflow-x-auto rounded-lg border border-line bg-[#0a0c0e] px-3.5 py-2.5 font-mono text-[11px] leading-relaxed text-[#d7e6b4]">
                      {step.code}
                    </pre>
                  </div>
                </div>
              </li>
            ))}
          </ol>

          <div className="notice mt-6">
            <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-faint">
              Note
            </span>
            <span>
              Email/password sign-up may require email confirmation depending on
              your Supabase project settings. Add the callback URL above so the
              confirmation link can return to this app.
            </span>
          </div>

          <p className="mt-6 text-[11.5px] text-faint">
            Migration and security details are documented in{" "}
            <span className="font-mono text-muted">README.md</span>. Tests run
            without a Supabase project against an isolated Postgres instance.
          </p>
        </div>
      </main>
    </div>
  );
}
