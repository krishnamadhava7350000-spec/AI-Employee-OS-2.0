import { getSiteUrl } from "@/lib/env";
import { normalizeOrigin } from "@/lib/security/origin";

const WILDCARD_HOSTS = new Set(["0.0.0.0", "::", "[::]", "[::0]"]);

/**
 * `next dev --hostname 0.0.0.0` reports that bind address as the request
 * origin, and Supabase only accepts redirect URLs it has allow-listed. A
 * wildcard bind host is therefore replaced with the configured site URL (or
 * localhost) so OAuth returns to a real, allow-listed origin.
 *
 * Production uses its configured HTTPS origin. Development keeps the concrete
 * preview host so the browser receives the callback on its PKCE cookie origin.
 */
export function resolveAuthOrigin(requestUrl: string, host?: string | null): string {
  const url = new URL(requestUrl);
  const configured = normalizeOrigin(getSiteUrl());
  if (process.env.NODE_ENV === "production" && configured?.startsWith("https://")) return configured;

  // NextRequest rewrites the loopback address to localhost. Restore the
  // browser's literal IP only for a matching local bind address and port.
  if (url.hostname === "localhost" && host) {
    for (const address of ["127.0.0.1", "[::1]"]) {
      const local = new URL(url.origin);
      local.hostname = address;
      if (local.host === host) return local.origin;
    }
  }

  if (!WILDCARD_HOSTS.has(url.hostname)) return url.origin;

  if (configured) return configured;

  return `http://localhost:${url.port || "3000"}`;
}
