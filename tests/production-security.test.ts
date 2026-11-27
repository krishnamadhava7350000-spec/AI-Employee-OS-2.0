import { afterEach, describe, expect, it, vi } from "vitest";
import { createScriptNonce, documentContentPolicy } from "@/lib/security/content-policy";
import { clientIp, ipBucket } from "@/lib/security/rate-limit";

afterEach(() => vi.unstubAllEnvs());

describe("Production document policy", () => {
  it("issues distinct script nonces and preserves a permitted embed origin", () => {
    const nonce = createScriptNonce();
    expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(createScriptNonce()).not.toBe(nonce);
    const policy = documentContentPolicy(nonce, "'self' https://customer.example");
    expect(policy).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    expect(policy).toContain("base-uri 'none'");
    expect(policy).toContain("frame-ancestors 'self' https://customer.example");
    expect(policy).not.toContain("'unsafe-eval'");
  });
});

describe("Public chat rate limits", () => {
  it("ignores proxy headers by default in production and uses only the configured source", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CHAT_CLIENT_IP_HEADER", "");
    const request = new Request("https://app.example/api", {
      headers: { "x-forwarded-for": "192.0.2.1, 192.0.2.2", "x-real-ip": "192.0.2.3" },
    });
    expect(clientIp(request)).toBe("unknown");
    vi.stubEnv("CHAT_CLIENT_IP_HEADER", "x-forwarded-for");
    expect(clientIp(request)).toBe("192.0.2.2");
    vi.stubEnv("CHAT_CLIENT_IP_HEADER", "cf-connecting-ip");
    expect(clientIp(request)).toBe("unknown");
  });

  it("rejects invalid addresses and normalizes equivalent IPv6 forms", () => {
    vi.stubEnv("CHAT_CLIENT_IP_HEADER", "x-real-ip");
    const request = (value: string) =>
      new Request("https://app.example/api", { headers: { "x-real-ip": value } });
    expect(clientIp(request("unknown-value"))).toBe("unknown");
    expect(clientIp(request("192.0.2.1, 192.0.2.2"))).toBe("unknown");
    expect(clientIp(request("2001:0db8:0:0:0:0:0:1"))).toBe(clientIp(request("2001:db8::1")));
  });

  it("separates starting a session from actions and isolates unverified addresses by employee", () => {
    expect(ipBucket("start", "192.0.2.1", "employee-a")).not.toBe(ipBucket("action", "192.0.2.1", "employee-a"));
    expect(ipBucket("start", "192.0.2.1", "employee-a")).not.toContain("192.0.2.1");
    expect(ipBucket("start", "unknown", "employee-a")).not.toBe(ipBucket("start", "unknown", "employee-b"));
  });
});
