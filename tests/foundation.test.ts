import { describe, expect, it, beforeEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listMemberships } from "@/lib/data/orgs";
import { FakeSupabase } from "./helpers/fake-supabase";
import {
  getSupabaseEnvStatus,
  getSupabasePublicConfig,
  getServerEnv,
  isSupabaseConfigured,
} from "@/lib/env";
import { redact } from "@/lib/logging/logger";
import {
  canManageBilling,
  canManageOrganization,
  isOrgRole,
} from "@/lib/auth/roles";
import {
  getProviderReadiness,
  registerProvider,
  requireProviderFor,
  resetProviderRegistry,
} from "@/lib/providers/registry";
import {
  safeInternalPath,
  slugifyOrgName,
  withSlugSuffix,
} from "@/lib/validation/org";

const validEnv = {
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "a".repeat(40),
};

beforeEach(() => {
  resetProviderRegistry();
});

describe("slug generation", () => {
  it("normalizes names into URL-safe slugs", () => {
    expect(slugifyOrgName("Acme Studio!")).toBe("acme-studio");
    expect(slugifyOrgName("Café & Co.")).toBe("cafe-co");
    expect(slugifyOrgName("  --North Star--  ")).toBe("north-star");
  });

  it("falls back for names that cannot form a slug", () => {
    expect(slugifyOrgName("A")).toBe("workspace");
    expect(slugifyOrgName("!!!")).toBe("workspace");
  });

  it("caps length and appends a conflict suffix", () => {
    const long = slugifyOrgName("x".repeat(120));
    expect(long.length).toBeLessThanOrEqual(48);
    const suffixed = withSlugSuffix(long, "ab12cd");
    expect(suffixed.length).toBeLessThanOrEqual(60);
    expect(suffixed.endsWith("-ab12cd")).toBe(true);
  });
});

describe("internal redirects", () => {
  it("accepts only same-origin paths", () => {
    expect(safeInternalPath("/team?tab=1", "/dashboard")).toBe("/team?tab=1");
    expect(safeInternalPath("https://evil.example", "/dashboard")).toBe(
      "/dashboard",
    );
    expect(safeInternalPath("//evil.example", "/dashboard")).toBe("/dashboard");
    expect(safeInternalPath("/\\evil", "/dashboard")).toBe("/dashboard");
    expect(safeInternalPath(undefined, "/dashboard")).toBe("/dashboard");
  });
});

describe("role permissions", () => {
  it("limits organization management to owners and admins", () => {
    expect(canManageOrganization("owner")).toBe(true);
    expect(canManageOrganization("admin")).toBe(true);
    expect(canManageOrganization("member")).toBe(false);
  });

  it("reserves billing for owners", () => {
    expect(canManageBilling("owner")).toBe(true);
    expect(canManageBilling("admin")).toBe(false);
  });

  it("rejects unknown roles", () => {
    expect(isOrgRole("superadmin")).toBe(false);
    expect(isOrgRole(null)).toBe(false);
  });

  it("uses only the signed-in user's membership even when teammates' rows are visible", async () => {
    const fake = new FakeSupabase();
    const organization = { id: "shared", name: "Shared workspace", slug: "shared-workspace", created_at: "2026-01-01" };
    fake.table("memberships").push(
      { id: "teammate", user_id: "owner", role: "owner", created_at: "2026-01-01", organizations: organization },
      { id: "mine", user_id: "admin", role: "admin", created_at: "2026-01-02", organizations: organization },
    );
    expect(await listMemberships(fake as unknown as SupabaseClient, "admin")).toMatchObject([
      { membershipId: "mine", role: "admin", organization: { id: "shared" } },
    ]);
  });
});

describe("log redaction", () => {
  it("redacts sensitive keys at any depth", () => {
    const result = redact({
      userId: "u1",
      authorization: "Bearer secret",
      nested: {
        apiKey: "sk-123",
        password: "hunter2",
        safe: "visible",
      },
      list: [{ token: "abc", label: "kept" }],
    }) as Record<string, unknown>;

    expect(result).toMatchObject({
      userId: "u1",
      authorization: "[redacted]",
      nested: { apiKey: "[redacted]", password: "[redacted]", safe: "visible" },
      list: [{ token: "[redacted]", label: "kept" }],
    });
  });

  it("handles errors and circular references", () => {
    const circular: Record<string, unknown> = { name: "loop" };
    circular.self = circular;

    const result = redact({
      error: new Error("boom"),
      circular,
    }) as { error: { message: string }; circular: { self: string } };

    expect(result.error.message).toBe("boom");
    expect(result.circular.self).toBe("[circular]");
  });
});

describe("environment validation", () => {
  it("accepts a complete Supabase config", () => {
    expect(getSupabaseEnvStatus(validEnv)).toEqual({
      configured: true,
      missing: [],
      invalid: false,
    });
    expect(isSupabaseConfigured(validEnv)).toBe(true);
    expect(getServerEnv(validEnv).LOG_LEVEL).toBe("info");
    expect(getSupabasePublicConfig(validEnv)).toEqual({
      url: validEnv.NEXT_PUBLIC_SUPABASE_URL,
      anonKey: validEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    });
  });

  it("reports missing keys without values", () => {
    expect(getSupabaseEnvStatus({})).toEqual({
      configured: false,
      missing: [
        "NEXT_PUBLIC_SUPABASE_URL",
        "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      ],
      invalid: false,
    });
  });

  it("flags present but invalid values", () => {
    expect(
      getSupabaseEnvStatus({
        NEXT_PUBLIC_SUPABASE_URL: "not-a-url",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "short",
      }),
    ).toEqual({ configured: false, missing: [], invalid: true });
  });
});

describe("provider gating", () => {
  it("reports no provider by default", () => {
    expect(getProviderReadiness().status).toBe("not_configured");
  });

  it("refuses to resolve a provider when none is approved", () => {
    expect(() => requireProviderFor("text-generation")).toThrowError(
      /no approved provider/i,
    );
  });

  it("resolves only explicitly registered providers", () => {
    registerProvider({
      id: "fake",
      label: "Fake",
      capabilities: ["text-generation"],
      async generateText() {
        return { text: "ok", providerId: "fake", model: "fake-1" };
      },
    });

    expect(requireProviderFor("text-generation").id).toBe("fake");
    expect(getProviderReadiness().status).toBe("available");
    expect(() => requireProviderFor("telephony")).toThrowError(
      /no approved provider/i,
    );
  });
});
