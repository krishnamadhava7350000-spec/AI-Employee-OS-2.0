import { describe, expect, it, vi } from "vitest";
import { reconcileUsageSample } from "../scripts/reconcile-provider-usage";
import { createExperientialProvider } from "@/lib/providers/experiential";

const local = (id: string | null, input: number | null = 10, output: number | null = 2, kind = "chat") => ({
  gateway_request_id: id, input_tokens: input, output_tokens: output, kind,
});
const settled = (id: string, input = 10, output = 2, finish = "stop") => Response.json({ data: {
  id: `gen-${id}`, tokens_prompt: input, tokens_completion: output, finish_reason: finish,
} });

describe("Read-only usage reconciliation", () => {
  it("compares only the chosen gateway records and distinguishes incomplete evidence", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(settled("chat-match"))
      .mockResolvedValueOnce(settled("embedding-match", 0, 0))
      .mockResolvedValueOnce(settled("difference", 18))
      .mockResolvedValueOnce(settled("unknown"))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(settled("cancelled", 10, 2, "cancelled"));
    expect(await reconcileUsageSample([
      local("chat-match"), local("embedding-match", 0, null, "knowledge_query"), local("difference"),
      local("unknown", 10, null), local("missing-settlement"), local("cancelled"), local(null),
    ], "fixture-key", fetcher)).toEqual({
      sampled: 7, matched: 2, differences: 1, missing_app_counts: 1, unlinked: 1, settlement_unavailable: 1, gateway_not_completed: 1,
    });
    expect(fetcher).toHaveBeenCalledTimes(6);
    for (const [url, options] of fetcher.mock.calls) {
      expect(String(url)).toMatch(/^https:\/\/api\.experientiallabs\.ai\/api\/v1\/generation\?id=/);
      expect(options).toMatchObject({ method: "GET", redirect: "error" });
    }
  });

  it("rejects mismatched identity and stops on gateway errors without retrying", async () => {
    const mismatched = vi.fn().mockResolvedValue(settled("wrong"));
    await expect(reconcileUsageSample([local("correct")], "fixture-key", mismatched)).rejects.toThrow("unexpected usage record");
    const limited = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
    await expect(reconcileUsageSample([local("one"), local("two")], "fixture-key", limited)).rejects.toThrow("HTTP 429");
    expect(limited).toHaveBeenCalledTimes(1);
  });

  it.each([
    { baseUrl: "https://api.experientiallabs.ai/v1", expected: "opaque-gateway-id" },
    { baseUrl: "https://example.test/v1", expected: undefined },
  ])("captures chat IDs only from the Experiential origin ($baseUrl)", async ({ baseUrl, expected }) => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ choices: [{ message: { content: "hello" } }] },
      { headers: { "x-request-id": "opaque-gateway-id" } }));
    try {
      const provider = createExperientialProvider({ apiKey: "fixture-only", dimensions: 1536, model: "fixture-chat", embeddingModel: "fixture-embed", baseUrl });
      const reply = await provider.generateChat!({ messages: [], requestId: "fixture" });
      expect(reply.gatewayRequestId).toBe(expected);
    } finally { fetcher.mockRestore(); }
  });
});
