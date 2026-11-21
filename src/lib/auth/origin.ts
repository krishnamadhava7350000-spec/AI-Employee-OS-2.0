import { getSiteUrl } from "@/lib/env";

const WILDCARD_HOSTS = new Set(["0.0.0.0", "::", "[::]", "[::0]"]);

/**
 * `next dev --hostname 0.0.0.0` reports that bind address as the request
 * origin, and Supabase only accepts redirect URLs it has allow-listed. A
 * wildcard bind host is therefore replaced with the configured site URL (or
 * localhost) so OAuth returns to a real, allow-listed origin.
 *
 * A concrete host is kept as-is: the PKCE verifier cookie is scoped to the host
 * the browser actually visited, so rewriting a real host would lose it.
 */
export function resolveAuthOrigin(requestUrl: string): string {
  const url = new URL(requestUrl);
  if (!WILDCARD_HOSTS.has(url.hostname)) return url.origin;

  const configured = getSiteUrl();
  if (configured) return configured;

  return `http://localhost:${url.port || "3000"}`;
}
