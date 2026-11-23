import { afterEach, expect, it, vi } from "vitest";
import { createChatFailoverProvider, rankedFreeChatModels } from "@/lib/providers/chat-failover";

const config = {
  apiKey: "test-key",
  model: "gpt-6-luna",
  embeddingModel: "text-embedding-3-small",
  dimensions: 1536,
};
const models = rankedFreeChatModels("deepseek-v4.1-flash, clef, gpt-6-luna");
const input = {
  messages: [{ role: "user" as const, content: "Hello" }],
  requestId: "test",
};

afterEach(() => vi.unstubAllGlobals());

it("tries ranked eligible models after a model-specific rejection", async () => {
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ error: { code: "model_quota_exceeded" } }, { status: 429 }))
    .mockResolvedValueOnce(Response.json({
      choices: [{ message: { content: "Hello from DeepSeek" }, finish_reason: "stop" }],
    }));
  vi.stubGlobal("fetch", fetchMock);

  const reply = await createChatFailoverProvider(config, models, true).generateChat!(input);

  expect(reply.text).toBe("Hello from DeepSeek");
  expect(fetchMock.mock.calls.map(([, options]) => JSON.parse(String(options?.body)).model))
    .toEqual(["gpt-6-luna", "deepseek-v4.1-flash"]);
});

it("goes directly to demo after an account-level quota response", async () => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json(
    { error: { code: "insufficient_quota" } },
    { status: 429 },
  ));
  vi.stubGlobal("fetch", fetchMock);

  await expect(createChatFailoverProvider(config, models, true).generateChat!(input))
    .resolves.toMatchObject({ model: "local-demo" });
  expect(fetchMock).toHaveBeenCalledOnce();
});

it("does not retry a transport failure with an unknown outcome", async () => {
  const fetchMock = vi.fn().mockRejectedValue(new DOMException("Timed out", "TimeoutError"));
  vi.stubGlobal("fetch", fetchMock);

  await expect(createChatFailoverProvider(config, models, true).generateChat!(input))
    .rejects.toThrow("AI provider request failed");
  expect(fetchMock).toHaveBeenCalledOnce();
});

it("makes no gateway calls if no free model is configured", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);

  await expect(createChatFailoverProvider(config, [], true).generateChat!(input))
    .resolves.toMatchObject({ model: "local-demo" });
  expect(fetchMock).not.toHaveBeenCalled();
});
