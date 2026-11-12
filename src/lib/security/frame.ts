import { normalizeOrigin } from "./origin";

/**
 * Embedding is restricted by CSP rather than X-Frame-Options: only same-origin
 * pages and the employee's explicit origins may frame the embed. X-Frame-Options
 * cannot express an allowlist, so it is not used.
 */
export function frameAncestorsPolicy(allowedOrigins: string[]): string {
  const origins = [
    ...new Set(
      allowedOrigins
        .map((origin) => normalizeOrigin(origin))
        .filter((origin): origin is string => Boolean(origin)),
    ),
  ];

  return ["'self'", ...origins].join(" ");
}
