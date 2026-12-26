import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  dashboardKeys,
  moduleFromPath,
  moduleNames,
  visibleWorkspaceModules,
  workspaceMapDestinationModules,
} from "@/components/workspace/modules";
import { PLAN_COMPARISON_ROWS, PLATFORM_PLANS } from "@/lib/plans";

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

  it("exposes billing navigation only to billing-authorized roles without duplicating routes", () => {
    const memberHrefs = workspaceMapDestinationModules(false, false).map(d => d.href);
    const adminHrefs = workspaceMapDestinationModules(true, false).map(d => d.href);
    const ownerHrefs = workspaceMapDestinationModules(true, true).map(d => d.href);
    const ownerSidebarHrefs = visibleWorkspaceModules(true, true).map(d => d.href);
    const adminSidebarHrefs = visibleWorkspaceModules(true, false).map(d => d.href);

    expect(memberHrefs).not.toContain("/billing");
    expect(memberHrefs).not.toContain("/analytics");
    expect(adminHrefs).toContain("/analytics");
    expect(adminHrefs).not.toContain("/billing");
    expect(ownerHrefs).toContain("/billing");
    expect(ownerSidebarHrefs).toContain("/billing");
    expect(adminSidebarHrefs).not.toContain("/billing");
    expect(new Set(ownerHrefs).size).toBe(ownerHrefs.length);
  });

  it("keeps shared public and workspace plan tiers valid without duplicates", () => {
    expect(PLATFORM_PLANS.length).toBe(3);
    expect(new Set(PLATFORM_PLANS.map(p => p.id)).size).toBe(PLATFORM_PLANS.length);
    for (const plan of PLATFORM_PLANS) {
      expect(plan.publicCta.href.startsWith("/")).toBe(true);
      expect(plan.workspaceCta.href.startsWith("/")).toBe(true);
      expect(plan.details.length).toBeGreaterThan(0);
    }
    expect(PLAN_COMPARISON_ROWS.length).toBeGreaterThanOrEqual(5);
  });
});
