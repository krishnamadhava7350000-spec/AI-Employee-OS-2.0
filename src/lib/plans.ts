export type PlatformPlan = {
  id: string;
  badge: string;
  name: string;
  priceLabel: string;
  billingNote: string;
  summary: string;
  details: readonly string[];
  publicCta: { label: string; href: string };
  workspaceCta: { label: string; href: string };
};

export const CHANNEL_PLAN_TEST_CREDITS = 649;

export const PLATFORM_PLANS: readonly PlatformPlan[] = [
  {
    id: "sandbox",
    badge: "Sandbox · No card required",
    name: "Workspace & Playground",
    priceLabel: "₹0 pilot rehearsal",
    billingNote: "No live card charge",
    summary:
      "Create AI employees, index approved knowledge, and test web chat, browser voice, and workflow rules inside your private workspace.",
    details: [
      "Trial credits & virtual clock in Operations studio",
      "Policy gate checks before publishing changes",
      "Zero automatic paid upgrades or card entry",
    ],
    publicCta: { label: "Start free sandbox", href: "/signup" },
    workspaceCta: { label: "Open Operations studio", href: "/calls/studio?tab=plan" },
  },
  {
    id: "metered",
    badge: "Metered · Owner approved",
    name: "Usage & Customer Pricing",
    priceLabel: "Pay-as-configured",
    billingNote: "Tracked monthly per token & minute",
    summary:
      "Track settled Experiential Labs token charges in Billing, set custom INR customer rates per million tokens or minute, and prepare before-tax invoice drafts.",
    details: [
      "Monthly settled usage ledger in Billing",
      "Per-unit INR rate calculator & invoice drafts",
      "Owner-only access enforced by Postgres RLS",
    ],
    publicCta: { label: "Inspect in workspace", href: "/login?next=%2Fbilling%2Fpricing" },
    workspaceCta: { label: "Open Customer pricing", href: "/billing/pricing" },
  },
  {
    id: "voice-whatsapp",
    badge: "Gated · Explicit approval",
    name: "Phone & WhatsApp Rollout",
    priceLabel: `${CHANNEL_PLAN_TEST_CREDITS} test credits per channel per month`,
    billingNote: "Sandbox test credits; live carrier approval required",
    summary:
      "Rehearse inbound/outbound Indian calls and WhatsApp follow-ups in sandbox mode before enabling a verified carrier or Meta Business sender.",
    details: [
      "Carrier verification & opt-in gates enforced",
      "Live provider spend stays locked until approved",
      "Call logs, handoffs & receipts scoped per workspace",
    ],
    publicCta: { label: "Test call studio", href: "/login?next=%2Fcalls%2Fstudio%3Ftab%3Dplan" },
    workspaceCta: { label: "Configure channel plan", href: "/calls/studio?tab=plan" },
  },
] as const;

export type PlanComparisonRow = {
  capability: string;
  sandbox: string;
  metered: string;
  voiceWhatsapp: string;
};

export const PLAN_COMPARISON_ROWS: readonly PlanComparisonRow[] = [
  {
    capability: "Web chat & embeddable widget",
    sandbox: "Included (Playground & rehearsal)",
    metered: "Included with configured provider",
    voiceWhatsapp: "Included across connected channels",
  },
  {
    capability: "Approved knowledge & PDF review",
    sandbox: "Included (keyword + vector when active)",
    metered: "Metered per embedding batch",
    voiceWhatsapp: "Shared across voice & chat",
  },
  {
    capability: "Browser voice dictation & TTS",
    sandbox: "Included in private Playground",
    metered: "Browser & configured gateway",
    voiceWhatsapp: "Paired with voice bridge rehearsal",
  },
  {
    capability: "Phone & WhatsApp delivery",
    sandbox: "Simulated receipts only",
    metered: "Draft INR per-minute billing",
    voiceWhatsapp: "Gated until carrier & Meta approval",
  },
  {
    capability: "Billing, invoices & credit limits",
    sandbox: "Virtual trial clock & mock credits",
    metered: "Monthly ledger + INR drafts",
    voiceWhatsapp: "Per-channel quota + owner approval",
  },
  {
    capability: "Team members & tenant RLS",
    sandbox: "Owner, Admin & Member roles",
    metered: "Owner-scoped billing controls",
    voiceWhatsapp: "Full audit trail & human handoff",
  },
] as const;
