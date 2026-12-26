import Link from "next/link";
import { Logo } from "@/components/logo";

export function SiteHeader({ onHome = false }: { onHome?: boolean }) {
  return (
    <header className="site-header">
      <div className="site-shell">
        <Logo />
        <nav className="site-nav" aria-label="Product">
          <Link href={onHome ? "#how" : "/#how"}>How work moves</Link>
          <Link href={onHome ? "#channels" : "/#channels"}>Channels</Link>
          <Link href={onHome ? "#control" : "/#control"}>Control</Link>
          <Link href="/pricing">Plans &amp; pricing</Link>
        </nav>
        <div className="site-header-actions">
          <Link href="/pricing" className="site-mobile-plans">Plans</Link>
          <Link href="/login">Sign in</Link>
          <Link className="site-button" href="/signup">
            Create an employee <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-shell">
        <Logo />
        <div>
          <Link href="/pricing">Plans &amp; pricing</Link>
          <Link href="/setup">Setup</Link>
          <Link href="/api/health">Health</Link>
          <Link href="/login">Sign in</Link>
        </div>
      </div>
      <div className="site-shell">
        <p className="site-fineprint">
          All demo sequences use synthetic data and simulated actions. Live provider spend stays off until a workspace owner approves it.
        </p>
      </div>
    </footer>
  );
}
