"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const BILLING_TABS = [
  { href: "/billing", label: "Usage & spend", exact: true },
  { href: "/billing/plans", label: "Plans & tiers", exact: true },
  { href: "/billing/pricing", label: "Customer pricing", exact: false },
  { href: "/billing/invoices", label: "Invoice drafts", exact: false },
  { href: "/calls/studio?tab=plan", label: "Sandbox plan & credits", exact: false },
] as const;

export function BillingNav() {
  const pathname = usePathname();

  return (
    <nav className="mb-5 flex flex-wrap gap-2" aria-label="Billing sections">
      {BILLING_TABS.map(({ href, label, exact }) => {
        const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`btn btn-sm ${active ? "btn-primary" : "btn-ghost"}`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
