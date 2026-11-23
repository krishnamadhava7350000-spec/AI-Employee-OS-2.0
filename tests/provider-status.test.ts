import { describe, expect, it, vi } from "vitest";
import {
  getProviderStatus,
  providerHealthStatus,
  publicChatLabel,
  type ProviderMode,
} from "@/lib/providers";

const MODES: ProviderMode[] = ["experiential", "demo", "disabled"];

describe("provider health status", () => {
  it("uses Luna when an older environment still selects Clef", () => {
    vi.stubEnv("EXPLABS_API_KEY", "mock-key");
    vi.stubEnv("EXPLABS_MODEL", "clef");
    vi.stubEnv("EXPLABS_AUTO_SWITCH", "false");
    try {
      expect(getProviderStatus()).toMatchObject({
        mode: "experiential",
        model: "gpt-6-luna",
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("maps each runtime provider mode to its own health value", () => {
    expect(providerHealthStatus("experiential")).toBe("available");
    expect(providerHealthStatus("demo")).toBe("demo");
    expect(providerHealthStatus("disabled")).toBe("not_configured");
  });

  it("does not collapse every mode into a healthy status", () => {
    const statuses = MODES.map(providerHealthStatus);
    expect(new Set(statuses).size).toBe(MODES.length);
    expect(statuses).not.toContain(undefined);
  });
});

describe("public chat label", () => {
  it("blocks chat when the service key exists but no provider is configured", () => {
    expect(publicChatLabel(true, "disabled")).toBe("Blocked — no provider");
  });

  it("reports the transport as disabled when the service key is missing", () => {
    expect(publicChatLabel(false, "disabled")).toBe("Disabled");
    expect(publicChatLabel(false, "demo")).toBe("Disabled");
    expect(publicChatLabel(false, "experiential")).toBe("Disabled");
  });

  it("reports chat as available for the demo and approved providers", () => {
    expect(publicChatLabel(true, "demo")).toBe("Available");
    expect(publicChatLabel(true, "experiential")).toBe("Available");
  });

  it("only advertises availability when a provider can actually answer", () => {
    expect(
      MODES.filter((mode) => publicChatLabel(true, mode) === "Available"),
    ).toEqual(["experiential", "demo"]);
  });
});
