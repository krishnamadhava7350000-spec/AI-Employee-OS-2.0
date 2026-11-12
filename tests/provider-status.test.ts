import { describe, expect, it } from "vitest";
import {
  providerHealthStatus,
  publicChatLabel,
  type ProviderMode,
} from "@/lib/providers";

const MODES: ProviderMode[] = ["experiential", "demo", "disabled"];

describe("provider health status", () => {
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
