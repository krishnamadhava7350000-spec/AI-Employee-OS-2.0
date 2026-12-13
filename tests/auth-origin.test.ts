import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveAuthOrigin } from "@/lib/auth/origin";

const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;

afterEach(() => {
  vi.unstubAllEnvs();
  if (originalSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
  else process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
});

describe("resolveAuthOrigin", () => {
  it("keeps the host the browser actually used", () => {
    expect(resolveAuthOrigin("http://localhost:3000/auth/google")).toBe(
      "http://localhost:3000",
    );
    expect(resolveAuthOrigin("https://app.example.com/auth/google")).toBe(
      "https://app.example.com",
    );
  });

  it("restores only the matching browser loopback authority after Next normalizes it", () => {
    const normalized = "http://localhost:4173/auth/recovery";
    expect(resolveAuthOrigin(normalized, "127.0.0.1:4173")).toBe("http://127.0.0.1:4173");
    expect(resolveAuthOrigin(normalized, "127.0.0.1:9000")).toBe("http://localhost:4173");
    expect(resolveAuthOrigin(normalized, "other.example:4173")).toBe("http://localhost:4173");
  });

  it("replaces a wildcard bind host with the configured site URL", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://app.example.com/";
    expect(resolveAuthOrigin("http://0.0.0.0:3000/auth/google")).toBe(
      "https://app.example.com",
    );
  });

  it("falls back to localhost with the request port when no site URL is set", () => {
    delete process.env.NEXT_PUBLIC_SITE_URL;
    expect(resolveAuthOrigin("http://0.0.0.0:4311/auth/callback")).toBe(
      "http://localhost:4311",
    );
    expect(resolveAuthOrigin("http://[::]:3000/auth/callback")).toBe(
      "http://localhost:3000",
    );
  });

  it("uses the configured HTTPS origin in production and keeps localhost previews", () => {
    vi.stubEnv("NODE_ENV", "production");
    process.env.NEXT_PUBLIC_SITE_URL = "https://app.example.com/";
    expect(resolveAuthOrigin("http://internal-alias.example/auth/callback")).toBe("https://app.example.com");
    process.env.NEXT_PUBLIC_SITE_URL = "http://127.0.0.1:3000";
    expect(resolveAuthOrigin("http://localhost:3000/auth/callback")).toBe("http://localhost:3000");
  });
});
