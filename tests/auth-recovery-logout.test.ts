import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as startGoogle } from "@/app/auth/google/route";
import { GET as callback } from "@/app/auth/callback/route";
import { GET as receiveRecovery } from "@/app/auth/recovery/route";
import { POST as signOut } from "@/app/auth/sign-out/route";
import { requestPasswordReset, updateRecoveredPassword } from "@/app/(auth)/recovery-actions";
import { RECOVERY_COOKIE } from "@/lib/auth/recovery";
import { resetEnvCache } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const state = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  memberships: [{ organization: { id: "example" } }] as unknown[],
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => state.cookies.has(name) ? { name, value: state.cookies.get(name) } : undefined,
    getAll: () => Array.from(state.cookies, ([name, value]) => ({ name, value })),
    set: (name: string, value: string, options?: { maxAge?: number }) => {
      if (options?.maxAge === 0) state.cookies.delete(name);
      else state.cookies.set(name, value);
    },
    delete: (name: string) => state.cookies.delete(name),
  }),
  headers: async () => new Headers({ origin: "https://app.example" }),
}));
vi.mock("@/lib/data/orgs", () => ({ listMemberships: async () => state.memberships }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(path); } }));

const site = "https://app.example";
const user = { id: "11111111-1111-4111-8111-111111111111", email: "user@example.test",
  aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const session = () => ({ access_token: [encode({ alg: "HS256" }), encode({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 }), "signature"].join("."),
  refresh_token: "test-refresh", token_type: "bearer", expires_in: 3600, user });
const form = (fields: Record<string, string>) => {
  const input = new FormData();
  for (const [key, value] of Object.entries(fields)) input.set(key, value);
  return input;
};

let password: string;
let resetLink: URL;
let recoveryChallenge: string;
let used: boolean;
let identityUnavailable: boolean;
let revocationAttempts: number;

beforeEach(() => {
  state.cookies.clear(); state.memberships = [{ organization: { id: "example" } }];
  password = "initial-access"; used = false; identityUnavailable = false; revocationAttempts = 0;
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fixture.example");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "local-anonymous-fixture-key");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", site);
  resetEnvCache();
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname !== "fixture.example") throw new Error("unexpected fixture destination");
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (url.pathname === "/auth/v1/recover") {
      resetLink = new URL(url.searchParams.get("redirect_to")!);
      recoveryChallenge = body.code_challenge;
      return Response.json({});
    }
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body.code_verifier));
      if (!used && body.auth_code === "valid-code" && Buffer.from(digest).toString("base64url") === recoveryChallenge) {
        used = true; return Response.json(session());
      }
      return Response.json({ code: "otp_expired", message: "Expired" }, { status: 400 });
    }
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      return body.password === password ? Response.json(session())
        : Response.json({ code: "invalid_credentials", message: "Wrong password" }, { status: 400 });
    }
    if (url.pathname === "/auth/v1/user" && init?.method === "PUT") {
      password = body.password; return Response.json(user);
    }
    if (url.pathname === "/auth/v1/logout") {
      revocationAttempts++;
      return identityUnavailable ? Response.json({ message: "Offline" }, { status: 503 }) : new Response(null, { status: 204 });
    }
    if (url.pathname === "/auth/v1/user") {
      return identityUnavailable ? Response.json({ message: "Offline" }, { status: 503 }) : Response.json(user);
    }
    throw new Error("Unexpected auth fixture operation");
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); resetEnvCache(); });

async function requestLink(email = user.email) {
  await expect(requestPasswordReset(form({ email }))).rejects.toThrow("/forgot-password?notice=sent");
}
async function openLink(code: string) {
  resetLink.searchParams.set("code", code);
  const redirect = await receiveRecovery(new Request(resetLink));
  expect(redirect.headers.get("location")).toBe(site + "/reset-password");
  state.cookies.set(RECOVERY_COOKIE, redirect.cookies.get(RECOVERY_COOKIE)!.value);
}
const newPassword = () => form({ password: "verified-new-password", confirmPassword: "verified-new-password" });

it("consumes a recovery code with the original PKCE verifier, changes the password, and rejects replay", async () => {
  await requestLink();
  expect(resetLink.pathname).toBe("/auth/recovery");
  await openLink("valid-code");
  await expect(updateRecoveredPassword(newPassword())).rejects.toThrow("/login?notice=password_updated");
  expect(state.cookies.has("aeo-recovery")).toBe(false);
  await openLink("valid-code");
  await expect(updateRecoveredPassword(newPassword())).rejects.toThrow("/forgot-password?error=link");
  const normal = await createSupabaseServerClient();
  expect((await normal.auth.signInWithPassword({ email: user.email, password: "initial-access" })).error).toBeTruthy();
  expect((await normal.auth.signInWithPassword({ email: user.email, password: "verified-new-password" })).data.user?.id).toBe(user.id);
});

it("gives the same request acknowledgement for an unknown address and rejects expired links", async () => {
  await requestLink("unknown@example.test");
  await openLink("expired-code");
  await expect(updateRecoveredPassword(newPassword())).rejects.toThrow("/forgot-password?error=link");
  expect(password).toBe("initial-access");
});

it("preserves a safe Google return destination and routes new accounts to onboarding", async () => {
  const start = await startGoogle(new NextRequest(site + "/auth/google?next=%2Fknowledge"));
  const oauth = new URL(start.headers.get("location")!);
  const target = new URL(oauth.searchParams.get("redirect_to")!);
  expect(target.searchParams.get("next")).toBe("/knowledge");
  // The local identity fixture exchanges the SDK-generated PKCE challenge.
  recoveryChallenge = oauth.searchParams.get("code_challenge")!;
  target.searchParams.set("code", "valid-code");
  expect((await callback(new NextRequest(target))).headers.get("location")).toBe(site + "/knowledge");
  state.memberships = []; used = false;
  const again = await startGoogle(new NextRequest(site + "/auth/google?next=%2Fknowledge"));
  const nextOauth = new URL(again.headers.get("location")!);
  recoveryChallenge = nextOauth.searchParams.get("code_challenge")!;
  const nextTarget = new URL(nextOauth.searchParams.get("redirect_to")!);
  nextTarget.searchParams.set("code", "valid-code");
  expect((await callback(new NextRequest(nextTarget))).headers.get("location")).toBe(site + "/onboarding");
});

it("removes the current project's session and chunks even when the identity service is offline", async () => {
  const normal = await createSupabaseServerClient();
  await normal.auth.signInWithPassword({ email: user.email, password });
  state.cookies.set("aeo_org", "workspace"); state.cookies.set("sb-fixture-auth-token.1", "stale");
  state.cookies.set("sb-another-auth-token", "other-project");
  identityUnavailable = true;
  const result = await signOut(new Request(site + "/auth/sign-out", { method: "POST", headers: { origin: site } }));
  expect(revocationAttempts).toBeGreaterThan(0);
  expect(result.status).toBe(303);
  expect(result.headers.get("location")).toContain("signed_out_locally");
  expect([...state.cookies.keys()]).toEqual(["sb-another-auth-token"]);
  identityUnavailable = false;
  expect((await (await createSupabaseServerClient()).auth.getUser()).data.user).toBeNull();
});

it("rejects a cross-origin logout without modifying this browser's cookies", async () => {
  state.cookies.set("aeo_org", "workspace");
  const result = await signOut(new Request(site + "/auth/sign-out", { method: "POST", headers: { origin: "https://other.example" } }));
  expect(result.status).toBe(403);
  expect(state.cookies.has("aeo_org")).toBe(true);
});
