import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dashboardKeys, moduleFromPath, moduleNames } from "@/components/workspace/modules";

describe("workspace artwork", () => {
  it("keeps the destination identity on nested routes and shortcut targets", () => {
    for (const section of Object.keys(moduleNames)) {
      expect(moduleFromPath(`/${section}`)).toBe(section);
      expect(moduleFromPath(`/${section}/record/detail`)).toBe(section);
    }
    expect(moduleFromPath("/onboarding")).toBe("dashboard");
    expect(dashboardKeys.map(key => moduleFromPath(`/${key}`))).toEqual(dashboardKeys);
  });

  it("ships distinct icons, posters and alternate views for every destination", () => {
    for (const suffix of ["-icon", "", "-views"]) {
      const hashes = Object.keys(moduleNames).map(section => {
        const data = readFileSync(new URL(`../public/art/workspace/${section}${suffix}.webp`, import.meta.url));
        expect(data.toString("ascii", 8, 12)).toBe("WEBP");
        return createHash("sha256").update(data).digest("hex");
      });
      expect(new Set(hashes).size).toBe(hashes.length);
    }
  });
});
