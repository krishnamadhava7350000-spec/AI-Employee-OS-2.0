import { beforeEach, expect, it, vi } from "vitest";
import { updateFollowUpAction } from "@/app/(workspace)/follow-ups/actions";
import { AppError } from "@/lib/errors";

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  redirect: vi.fn((path: string): never => { throw new Error(path); }),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  requireOrganizationContext: async () => ({
    role: "owner",
    activeOrganization: { id: "workspace" },
    supabase: {},
  }),
}));
vi.mock(import("@/lib/data/follow-ups"), async (importOriginal) => ({
  ...await importOriginal(),
  updateFollowUp: mocks.update,
}));

function form() {
  const data = new FormData();
  data.set("id", "a1b2c3d4-1111-4111-8111-111111111111");
  data.set("updatedAt", "2026-11-24T00:00:00Z");
  data.set("assignedTo", "");
  data.set("status", "closed");
  return data;
}

beforeEach(() => vi.clearAllMocks());

it("keeps the request visible after a status change", async () => {
  mocks.update.mockResolvedValueOnce(undefined);
  await expect(updateFollowUpAction(form())).rejects.toThrow("/follow-ups?reference=a1b2c3d4&saved=1");
});

it("keeps the request visible after a stale edit is rejected", async () => {
  mocks.update.mockRejectedValueOnce(new AppError("conflict", "Stale edit", {
    publicMessage: "Reload and try again.",
  }));
  await expect(updateFollowUpAction(form())).rejects.toThrow("/follow-ups?error=Reload+and+try+again.&reference=a1b2c3d4");
});
