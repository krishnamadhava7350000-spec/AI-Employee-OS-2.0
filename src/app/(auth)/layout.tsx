import Link from "next/link";
import { Logo } from "@/components/logo";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="auth-shell">
      <aside className="auth-aside aside">
        <div className="flex items-center justify-between gap-4">
          <Logo />
          <nav className="flex items-center gap-4 text-[12px] text-muted" aria-label="Public navigation">
            <Link href="/" className="hover:text-ink">Home</Link>
            <Link href="/pricing" className="hover:text-ink">Plans &amp; pricing</Link>
          </nav>
        </div>

        <div className="my-auto max-w-[390px]">
          <p className="eyebrow">Governed by default</p>
          <p className="mt-4 text-[27px] font-medium leading-[1.15] tracking-[-0.03em]">
            One brain. Every channel.{" "}
            <span className="text-accent">No unverified success.</span>
          </p>
          <p className="mt-4 text-[12.5px] leading-[1.7] text-muted">
            AI Employee OS keeps identity, knowledge, policy and tool execution
            on one path — and keeps every tenant&apos;s data behind Postgres row
            level security.
          </p>

          <div className="mt-8 space-y-2.5">
            {[
              "Server-verified sessions, never client claims",
              "RLS on every tenant table",
              "Explicit provider approval, no auto-spend",
            ].map((item) => (
              <div
                key={item}
                className="flex items-center gap-2.5 text-[11.5px] text-muted"
              >
                <span className="h-1 w-1 rounded-full bg-accent" />
                {item}
              </div>
            ))}
          </div>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-topbar">
          <div className="lg:hidden">
            <Logo />
          </div>
          <nav className="flex items-center gap-4 text-[12px] text-muted" aria-label="Quick links">
            <Link href="/" className="hover:text-ink">← Home</Link>
            <Link href="/pricing" className="text-accent hover:underline">Plans &amp; pricing</Link>
          </nav>
        </div>
        {children}
      </main>
    </div>
  );
}
