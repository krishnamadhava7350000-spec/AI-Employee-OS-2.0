import { NextResponse, type NextRequest } from "next/server";
import { getEmployeeByPublicId } from "@/lib/data/employees";
import { getSupabaseEnvStatus } from "@/lib/env";
import { frameAncestorsPolicy } from "@/lib/security/frame";
import {
  createSupabaseServiceClient,
  isServiceRoleConfigured,
} from "@/lib/supabase/service";
import { refreshSession } from "@/lib/supabase/middleware";

const AUTH_PAGES = new Set(["/login", "/signup"]);
const PROTECTED_PREFIXES = [
  "/dashboard", "/employees", "/conversations", "/team", "/settings", "/onboarding",
  "/leads", "/campaigns", "/analytics", "/billing",
];
const EMBED_PATH = /^\/embed\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/?$/i;

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function embedPublicId(pathname: string): string | null {
  return EMBED_PATH.exec(pathname)?.[1] ?? null;
}

async function handle(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  const needsAuth = isProtectedPath(pathname) || AUTH_PAGES.has(pathname);

  // Public pages do not need a Supabase round trip.
  if (!needsAuth) return NextResponse.next();

  if (!getSupabaseEnvStatus().configured) {
    return NextResponse.redirect(new URL("/setup", request.url));
  }

  const { response, user } = await refreshSession(request);

  if (!user && isProtectedPath(pathname)) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  if (user && AUTH_PAGES.has(pathname)) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return response;
}

/**
 * The embed iframe is same-origin from the API's point of view, so the parent
 * site cannot be authorized from the request Origin header. CSP frame-ancestors
 * is the browser-enforced allowlist: the app itself plus the employee's
 * configured origins. Anything unknown or unavailable is not frameable.
 */
async function embedPolicy(publicId: string): Promise<string> {
  if (!getSupabaseEnvStatus().configured || !isServiceRoleConfigured()) {
    return "'none'";
  }

  try {
    const employee = await getEmployeeByPublicId(
      createSupabaseServiceClient(),
      publicId,
    );

    if (!employee || employee.status !== "active" || !employee.widgetEnabled) {
      return "'none'";
    }

    return frameAncestorsPolicy(employee.allowedOrigins);
  } catch {
    return "'none'";
  }
}

export async function middleware(request: NextRequest) {
  const response = await handle(request);
  const publicId = embedPublicId(request.nextUrl.pathname);
  const policy = publicId ? await embedPolicy(publicId) : "'self'";

  // Avoid duplicate CSP headers: a second policy would be intersected by the
  // browser and would silently block the configured embed origins.
  response.headers.set("Content-Security-Policy", `frame-ancestors ${policy}`);
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
