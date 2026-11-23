import { beforeEach, expect, it, vi } from "vitest";
import { createTextKnowledgeAction, uploadKnowledgeAction } from "@/app/(workspace)/knowledge/actions";

const mocks = vi.hoisted(() => ({
  ingest: vi.fn(),
  logError: vi.fn(),
  redirect: vi.fn((path: string): never => {
    throw new Error(`redirect:${path}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  requireOrganizationContext: async () => ({
    role: "owner",
    supabase: {},
    activeOrganization: { id: "org" },
    user: { id: "owner" },
  }),
}));
vi.mock("@/lib/knowledge/ingest", () => ({ ingestKnowledge: mocks.ingest }));
vi.mock("@/lib/knowledge/extract", () => ({
  extractUpload: async () => ({
    text: "Red saris cost 200 rupees.",
    fileName: "prices.txt",
    mimeType: "text/plain",
    sizeBytes: 26,
  }),
}));
vi.mock("@/lib/logging/logger", () => ({
  logger: { info: vi.fn(), error: mocks.logError },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.ingest.mockResolvedValue({ documentId: "doc", duplicate: false, chunkCount: 1 });
});

it("reports success after indexing a text or dictated note", async () => {
  const form = new FormData();
  form.set("title", "Prices");
  form.set("content", "Red saris cost 200 rupees.");

  await expect(createTextKnowledgeAction(form)).rejects.toThrow("redirect:/knowledge?saved=1");
  expect(mocks.redirect).toHaveBeenCalledOnce();
  expect(mocks.logError).not.toHaveBeenCalled();
});

it("reports an indexed duplicate after uploading a file", async () => {
  mocks.ingest.mockResolvedValue({ documentId: "doc", duplicate: true, chunkCount: 1 });
  const form = new FormData();
  form.set("file", new File(["Red saris cost 200 rupees."], "prices.txt"));

  await expect(uploadKnowledgeAction(form)).rejects.toThrow("redirect:/knowledge?saved=duplicate");
  expect(mocks.redirect).toHaveBeenCalledOnce();
  expect(mocks.logError).not.toHaveBeenCalled();
});

it("still reports a real indexing failure", async () => {
  mocks.ingest.mockRejectedValue(new Error("Embedding failed"));
  const form = new FormData();
  form.set("title", "Prices");
  form.set("content", "Red saris cost 200 rupees.");

  await expect(createTextKnowledgeAction(form)).rejects.toThrow(
    "redirect:/knowledge?error=The%20knowledge%20could%20not%20be%20indexed.",
  );
  expect(mocks.logError).toHaveBeenCalledOnce();
});
