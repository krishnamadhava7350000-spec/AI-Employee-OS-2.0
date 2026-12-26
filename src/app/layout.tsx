import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

// The production CSP nonce is supplied by middleware on each document request.
export const dynamic = "force-dynamic";

const allowIndexing = process.env.ALLOW_PUBLIC_INDEXING === "true";

export const metadata: Metadata = {
  title: {
    default: "AI Employee OS · AI Receptionist, Voice & Web Support",
    template: "%s · AI Employee OS",
  },
  description:
    "Deploy governed 24/7 AI employees and AI voice receptionists for web chat, phone calls, WhatsApp follow-ups, and appointment booking — backed by approved knowledge, human confirmation, and Postgres RLS.",
  keywords: [
    "AI Employee OS",
    "AI receptionist",
    "AI voice agent",
    "AI phone calling agent",
    "WhatsApp AI employee",
    "24/7 appointment booking AI",
    "multi-tenant AI support platform",
  ],
  applicationName: "AI Employee OS",
  openGraph: {
    title: "AI Employee OS · AI Receptionist, Voice & Web Support",
    description:
      "Give your AI employees approved knowledge, voice & phone workflows, human approval before actions, and verified outcome receipts.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "AI Employee OS · AI Receptionist, Voice & Web Support",
    description:
      "24/7 AI receptionists and support employees for web chat, voice, phone, and WhatsApp with human approval and verified receipts.",
  },
  robots: { index: allowIndexing, follow: allowIndexing },
};

export const viewport: Viewport = {
  themeColor: "#08090a",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
