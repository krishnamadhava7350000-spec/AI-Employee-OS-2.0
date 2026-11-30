"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType, ReactNode } from "react";

type NavItem = {
  href: string;
  label: string;
  icon: ComponentType;
  managersOnly?: boolean;
};

function OverviewIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="5" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
      <rect x="9" y="2" width="5" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
      <rect x="2" y="9" width="5" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
      <rect x="9" y="9" width="5" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function EmployeesIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
      <rect x="2.5" y="3.5" width="11" height="9" rx="2.2" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="6" cy="7.2" r="1.3" stroke="currentColor" strokeWidth="1.2" />
      <path d="M4.6 10.5c.3-1 1-1.5 1.9-1.5M9.4 7.2h2.2M9.4 9.2h2.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function KnowledgeIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
      <path d="M3 2.8h6.2L13 6.6v6.6H3V2.8Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M9 3v3.8h3.8M5.4 9h5.2M5.4 11.2h3.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function ConversationsIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
      <path d="M2.5 3.5h8.8v6.2H7l-2.6 2v-2H2.5V3.5Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M11.3 5.6h2.2v5.2h-1.4v1.6l-1.9-1.6" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}

function TeamIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
      <circle cx="6" cy="5.4" r="2.4" stroke="currentColor" strokeWidth="1.2" />
      <path d="M1.8 13.2c.4-2.2 2.1-3.5 4.2-3.5s3.8 1.3 4.2 3.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M10.6 3.4a2.3 2.3 0 0 1 0 4.4M11.6 10.2c1.5.4 2.4 1.5 2.7 3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
      <path d="M2 4.5h12M2 11.5h12" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="6" cy="4.5" r="1.6" fill="var(--color-canvas)" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="10.5" cy="11.5" r="1.6" fill="var(--color-canvas)" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function FollowUpsIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="m8 12 2.5 2.5L16 9" />
    </svg>
  );
}

function AnalyticsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true">
      <path d="M3 12V8m5 4V4m5 8V6" />
    </svg>
  );
}

function NavGlyph({ children }: { children: ReactNode }) {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
}

function CallsIcon() {
  return <NavGlyph>
    <path d="m7.8 3.4 2.1 4.1-2 2a14.6 14.6 0 0 0 6.6 6.6l2-2 4.1 2.1c.6.3.8 1 .6 1.6l-.5 1.6c-.3 1.1-1.3 1.8-2.4 1.7C10.2 20.2 3.8 13.8 2.9 5.7c-.1-1.1.6-2.1 1.7-2.4l1.6-.5c.6-.2 1.3 0 1.6.6Z"/>
    <path d="M14.6 3.4a7 7 0 0 1 6 6m-6-2.5a3.7 3.7 0 0 1 2.5 2.5"/>
  </NavGlyph>;
}

function MapIcon() {
  return <NavGlyph><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15"/></NavGlyph>;
}

function LeadsIcon() {
  return <NavGlyph><path d="M3 4h18l-7.3 8.5V19l-3.4 2v-8.5L3 4Z"/><path d="M7.5 8h9"/></NavGlyph>;
}

function CampaignsIcon() {
  return <NavGlyph><path d="M4 9h5l10-5v16l-10-5H4V9Zm4.8 6 .9 5H6.3L5 15m4-6v6m13-5v4"/></NavGlyph>;
}

function BillingIcon() {
  return <NavGlyph><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M3 9h18M6 15h4"/></NavGlyph>;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: OverviewIcon },
  { href: "/workspace-map", label: "Workspace map", icon: MapIcon },
  { href: "/employees", label: "Employees", icon: EmployeesIcon },
  { href: "/knowledge", label: "Knowledge", icon: KnowledgeIcon },
  { href: "/conversations", label: "Conversations", icon: ConversationsIcon },
  { href: "/calls", label: "Calls", icon: CallsIcon },
  { href: "/follow-ups", label: "Follow-ups", icon: FollowUpsIcon },
  { href: "/leads", label: "Leads", icon: LeadsIcon, managersOnly: true },
  { href: "/campaigns", label: "Campaigns", icon: CampaignsIcon, managersOnly: true },
  { href: "/analytics", label: "Analytics", icon: AnalyticsIcon, managersOnly: true },
  { href: "/team", label: "Team", icon: TeamIcon },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
];

export function workspaceMapDestinations(canManage: boolean, canBill: boolean) {
  const destinations = NAV_ITEMS.filter(({ href, managersOnly }) =>
    href !== "/workspace-map" && (!managersOnly || canManage),
  );
  if (canBill) destinations.push({ href: "/billing", label: "Billing", icon: BillingIcon });
  return destinations;
}

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarNav({ canManage }: { canManage: boolean }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Workspace" className="space-y-0.5">
      {NAV_ITEMS.filter((item) => canManage || !item.managersOnly).map(({ href, label, icon: Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            data-active={active}
            aria-current={active ? "page" : undefined}
            className="nav-link"
          >
            <Icon />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function MobileNav({ canManage }: { canManage: boolean }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Workspace" className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
      {NAV_ITEMS.filter((item) => canManage || !item.managersOnly).map(({ href, label, icon: Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-label={label}
            aria-current={active ? "page" : undefined}
            className={
              active
                ? "grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-raised-2 text-ink"
                : "grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-raised-2 hover:text-ink"
            }
          >
            <Icon />
          </Link>
        );
      })}
    </nav>
  );
}
