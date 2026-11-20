import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderMode } from "@/lib/providers";

const state = vi.hoisted(() => ({
  mode: "demo" as ProviderMode,
  configured: true,
  databaseOk: true,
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
      detail: "stubbed",
    }),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async () =>
      state.databaseOk
        ? { data: true, error: null }
        : { data: null, error: { message: "database down" } },
  }),
}));

import { GET } from "@/app/api/health/route";

async function health() {
  const response = await GET();
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  state.mode = "demo";
  state.configured = true;
  state.databaseOk = true;
});

describe("GET /api/health", () => {
  it("reports an approved provider as available", async () => {
    state.mode = "experiential";
    const { status, body } = await health();

    expect(status).toBe(200);
    expect(body).toEqual({
      status: "ok",
      checks: {
        environment: "ok",
        database: "reachable",
        providers: "available",
      },
    });
  });

  it("reports the demo fallback as demo, not available", async () => {
    state.mode = "demo";
    const { status, body } = await health();

    expect(status).toBe(200);
    expect(body.checks.providers).toBe("demo");
    expect(body.checks.providers).not.toBe("available");
  });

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
    state.mode = "demo";
    state.configured = false;
    const { status, body } = await health();

    expect(status).toBe(503);
    expect(body.status).toBe("unconfigured");
    expect(body.checks.database).toBe("not_checked");
    expect(body.checks.providers).toBe("demo");
  });
});
