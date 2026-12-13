import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderMode } from "@/lib/providers";

const state = vi.hoisted(() => ({
  mode: "experiential" as ProviderMode,
  indexingAllowed: true,
  configured: true,
  databaseOk: true,
  serviceStatus: 200,
  schemaError: "",
  schemaReady: true,
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    getSupabaseEnvStatus: () => ({
      configured: state.configured,
      missing: state.configured ? [] : ["NEXT_PUBLIC_SUPABASE_URL"],
    }),
  };
});

vi.mock("@/lib/providers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/providers")>();
  return {
    ...actual,
    getProviderStatus: () => ({
      mode: state.mode,
      label: state.mode,
      model: "stub-model",
      embeddingModel: "stub-embedding",
      dimensions: 1536,
      indexingAllowed: state.indexingAllowed && state.mode === "experiential",
      detail: "stubbed",
    }),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: () => ({
      abortSignal: async () => state.databaseOk
        ? { data: true, error: null }
        : { data: null, error: { message: "database down" } },
    }),
  }),
}));

vi.mock("@/lib/supabase/service", () => ({
  isServiceRoleConfigured: () => state.serviceStatus !== 0,
  createSupabaseServiceClient: () => ({
    from: () => ({ select: () => ({ limit: () => ({
      abortSignal: async () => ({ error: state.serviceStatus >= 400 ? {} : null, status: state.serviceStatus }),
    }) }) }),
    rpc: (name: string) => ({
      abortSignal: async () => ({
        data: name === "launch_readiness_employee_brief" && state.schemaReady,
        error: state.schemaError ? { code: state.schemaError } : null,
      }),
    }),
  }),
}));

import { GET } from "@/app/api/health/route";

async function health() {
  const response = await GET();
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  state.mode = "experiential";
  state.indexingAllowed = true;
  state.configured = true;
  state.databaseOk = true;
  state.serviceStatus = 200;
  state.schemaError = "";
  state.schemaReady = true;
});

describe("GET /api/health", () => {
  it("reports an unsafe trusted IP configuration without revealing the salt", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CHAT_CLIENT_IP_HEADER", "x-real-ip");
    vi.stubEnv("CHAT_IP_SALT", "short-synthetic-value");
    try {
      const result = await health();
      expect(result).toMatchObject({
        status: 503, body: { checks: { environment: "invalid_chat_ip_config" } },
      });
      expect(JSON.stringify(result.body)).not.toContain("short-synthetic-value");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("reports an approved provider as available", async () => {
    state.mode = "experiential";
    const { status, body } = await health();

    expect(status).toBe(200);
    expect(body).toEqual({
      status: "ok",
      checks: {
        environment: "ok",
        database: "reachable",
        serviceRole: "reachable",
        schema: "ready",
        providers: "available",
        knowledgeIndexing: "available",
      },
    });
  });

  it("distinguishes free-only chat from the ability to index new documents", async () => {
    state.indexingAllowed = false;
    expect(await health()).toMatchObject({
      status: 200,
      body: { checks: { providers: "available", knowledgeIndexing: "disabled" } },
    });
  });

  it("returns 503 if the launch migration is missing or required relations are absent", async () => {
    state.schemaError = "PGRST202";
    expect(await health()).toMatchObject({
      status: 503, body: { checks: { database: "reachable", serviceRole: "reachable", schema: "incomplete" } },
    });
    state.schemaError = "";
    state.schemaReady = false;
    expect(await health()).toMatchObject({
      status: 503, body: { checks: { schema: "incomplete" } },
    });
  });

  it.each([[401, "rejected"], [403, "rejected"], [404, "unreachable"], [0, "not_configured"]])(
    "degrades readiness when the service credential status is %s", async (serviceStatus, expected) => {
      state.serviceStatus = serviceStatus;
      const { status, body } = await health();
      expect(status).toBe(503);
      expect(body.checks).toMatchObject({ database: "reachable", serviceRole: expected });
    },
  );

  it("degrades readiness when no provider can answer chat", async () => {
    state.mode = "disabled";
    const { status, body } = await health();

    expect(status).toBe(503);
    expect(body.status).toBe("degraded");
    expect(body.checks.database).toBe("reachable");
    expect(body.checks.providers).toBe("not_configured");
  });

  it("keeps the providers field honest when the database is unreachable", async () => {
    state.mode = "disabled";
    state.databaseOk = false;
    const { status, body } = await health();

    expect(status).toBe(503);
    expect(body.status).toBe("degraded");
    expect(body.checks.database).toBe("unreachable");
    expect(body.checks.providers).toBe("not_configured");
  });

  it("does not call the database when Supabase is unconfigured", async () => {
    state.mode = "experiential";
    state.configured = false;
    const { status, body } = await health();

    expect(status).toBe(503);
    expect(body.status).toBe("unconfigured");
    expect(body.checks.database).toBe("not_checked");
    expect(body.checks.providers).toBe("available");
  });
});
