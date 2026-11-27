import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

// The production CSP nonce is supplied by middleware on each document request.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "AI Employee OS",
    template: "%s · AI Employee OS",
  },
  description:
    "A governed, multi-tenant platform for AI employees: grounded knowledge, approved actions, verified outcomes and tenant isolation.",
  applicationName: "AI Employee OS",
  robots: { index: false, follow: false },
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
