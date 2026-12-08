import { describe, expect, it, vi } from "vitest";
import {
  getAiProvider,
  getProviderStatus,
  providerHealthStatus,
  publicChatLabel,
  type ProviderMode,
} from "@/lib/providers";

const MODES: ProviderMode[] = ["experiential", "disabled"];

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

  it.each([
    ["", "false", "EXPLABS_API_KEY"],
    ["mock-key", "true", "EXPLABS_FREE_CHAT_MODELS"],
  ])("disables chat in development when gateway configuration is incomplete", (key, autoSwitch, missingSetting) => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ALLOW_DEMO_PROVIDER", "true");
    vi.stubEnv("EXPLABS_API_KEY", key);
    vi.stubEnv("EXPLABS_AUTO_SWITCH", autoSwitch);
    vi.stubEnv("EXPLABS_FREE_CHAT_MODELS", "");
    try {
      expect(getProviderStatus()).toMatchObject({
        mode: "disabled",
        detail: expect.stringContaining(missingSetting),
      });
      expect(getAiProvider).toThrow("Experiential Labs is not configured");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("maps each runtime provider mode to its own health value", () => {
    expect(providerHealthStatus("experiential")).toBe("available");
    expect(providerHealthStatus("disabled")).toBe("not_configured");
  });

  it("reports an unusable embedding size before advertising chat or indexing", () => {
    vi.stubEnv("EXPLABS_API_KEY", "mock-key");
    vi.stubEnv("EXPLABS_AUTO_SWITCH", "false");
    vi.stubEnv("EMBEDDING_DIMENSIONS", "1024");
    try {
      expect(getProviderStatus()).toMatchObject({
        mode: "disabled", indexingAllowed: false, detail: expect.stringContaining("1536"),
      });
      expect(getAiProvider).toThrow("Experiential Labs is not configured");
    } finally {
      vi.unstubAllEnvs();
    }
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
    expect(publicChatLabel(false, "experiential")).toBe("Disabled");
  });

  it("reports chat as available for the approved provider", () => {
    expect(publicChatLabel(true, "experiential")).toBe("Available");
  });

  it("only advertises availability when a provider can actually answer", () => {
    expect(
      MODES.filter((mode) => publicChatLabel(true, mode) === "Available"),
    ).toEqual(["experiential"]);
  });
});
