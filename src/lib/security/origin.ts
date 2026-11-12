export function normalizeOrigin(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export type OriginCheckInput = {
  originHeader: string | null;
  allowedOrigins: string[];
  requestUrl: string;
  siteUrl?: string;
};

/**
 * Browser POSTs carry Origin. A same-origin request is always allowed; a
 * cross-origin request must match the employee's explicit allowlist. A missing
 * Origin (server-to-server) is allowed only when it is not a browser-enforced
 * request — cookie SameSite plus this check cover the CSRF path.
 */
export function isOriginAllowed(input: OriginCheckInput): boolean {
  const header = input.originHeader?.trim();
  if (!header) return true;

  const origin = normalizeOrigin(header);
  if (!origin) return false;

  const requestOrigin = normalizeOrigin(input.requestUrl);
  if (requestOrigin && origin === requestOrigin) return true;

  const siteOrigin = normalizeOrigin(input.siteUrl);
  if (siteOrigin && origin === siteOrigin) return true;

  const allowed = new Set(
    input.allowedOrigins
      .map((value) => normalizeOrigin(value))
      .filter((value): value is string => Boolean(value)),
  );

  return allowed.has(origin);
}
