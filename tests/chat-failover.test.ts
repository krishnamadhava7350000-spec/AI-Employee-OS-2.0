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

  const reply = await createChatFailoverProvider(config, models).generateChat!(input);

  expect(reply.text).toBe("Hello from DeepSeek");
  expect(fetchMock.mock.calls.map(([, options]) => JSON.parse(String(options?.body)).model))
    .toEqual(["gpt-6-luna", "deepseek-v4.1-flash"]);
});

it("stops after an account-level quota response", async () => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json(
    { error: { code: "insufficient_quota" } },
    { status: 429 },
  ));
  vi.stubGlobal("fetch", fetchMock);

  await expect(createChatFailoverProvider(config, models).generateChat!(input))
    .rejects.toThrow("AI provider returned HTTP 429");
  expect(fetchMock).toHaveBeenCalledOnce();
});

it("does not retry a transport failure with an unknown outcome", async () => {
  const fetchMock = vi.fn().mockRejectedValue(new DOMException("Timed out", "TimeoutError"));
  vi.stubGlobal("fetch", fetchMock);

  await expect(createChatFailoverProvider(config, models).generateChat!(input))
    .rejects.toThrow("AI provider request failed");
  expect(fetchMock).toHaveBeenCalledOnce();
});

it("makes no gateway calls if no free model is configured", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);

  await expect(createChatFailoverProvider(config, []).generateChat!(input))
    .rejects.toThrow("No eligible free chat model is configured");
  expect(fetchMock).not.toHaveBeenCalled();
});

it("switches models when an alias outside the key's grant is rejected", async () => {
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ error: { code: "model_not_granted" } }, { status: 403 }))
    .mockResolvedValueOnce(Response.json({
      choices: [{ message: { content: "Hello from DeepSeek" }, finish_reason: "stop" }],
    }));
  vi.stubGlobal("fetch", fetchMock);

  const reply = await createChatFailoverProvider(config, models).generateChat!(input);

  expect(reply.text).toBe("Hello from DeepSeek");
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("switches models when an alias does not support chat", async () => {
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ error: { code: "unsupported_capability" } }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({
      choices: [{ message: { content: "Hello from DeepSeek" }, finish_reason: "stop" }],
    }));
  vi.stubGlobal("fetch", fetchMock);

  const reply = await createChatFailoverProvider(config, models).generateChat!(input);

  expect(reply.text).toBe("Hello from DeepSeek");
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("stops after the key itself is rejected", async () => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json(
    { error: { code: "invalid_api_key" } },
    { status: 401 },
  ));
  vi.stubGlobal("fetch", fetchMock);

  await expect(createChatFailoverProvider(config, models).generateChat!(input))
    .rejects.toThrow("AI provider returned HTTP 401");
  expect(fetchMock).toHaveBeenCalledOnce();
});

it("surfaces the last error when every approved model is rejected", async () => {
  const fetchMock = vi.fn(async () => Response.json(
    { error: { code: "model_unavailable" } },
    { status: 404 },
  ));
  vi.stubGlobal("fetch", fetchMock);

  await expect(createChatFailoverProvider(config, models).generateChat!(input))
    .rejects.toThrow("AI provider returned HTTP 404");
  expect(fetchMock).toHaveBeenCalledTimes(models.length);
});

it("tries another free alias after a free allowance is exhausted", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ error: { code: "free_limit_reached" } }, { status: 429 }))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: "Second free model" } }] }));
  vi.stubGlobal("fetch", fetchMock);
  const models = ["gpt-6-luna:free", "gpt-6-luna", "deepseek-v4.1-flash:free"];
  const reply = await createChatFailoverProvider(config, models).generateChat!(input);
  expect(reply.text).toBe("Second free model");
  expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).model)).toEqual(["gpt-6-luna:free", "deepseek-v4.1-flash:free"]);
});

it("does not cross into a potentially chargeable alias after all free allowances are exhausted", async () => {
  const fetchMock = vi.fn(async () => Response.json({ error: { code: "free_limit_reached" } }, { status: 429 }));
  vi.stubGlobal("fetch", fetchMock);
  const models = ["gpt-6-luna:free", "deepseek-v4.1-flash:free", "gpt-6-luna"];
  await expect(createChatFailoverProvider(config, models).generateChat!(input)).rejects.toThrow("HTTP 429");
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("logs only decisions for permitted models and never switches to a billable fallback in free-only mode",async()=>{
 const log=vi.spyOn(console,"log").mockImplementation(()=>{});
 const transport=vi.fn<typeof fetch>()
  .mockResolvedValueOnce(Response.json({error:{code:"model_unavailable"}},{status:503}))
  .mockResolvedValueOnce(Response.json({choices:[{message:{content:"Done"},finish_reason:"stop"}]}));
 vi.stubGlobal("fetch",transport);
 try{
 const chat=createChatFailoverProvider({...config,maximumSpendUsd:0},["gpt-6-luna:free","gpt-6-luna","deepseek-v4.1-flash:free"]);
 expect((await chat.generateChat!(input)).text).toBe("Done");
 const decisions=log.mock.calls.map(call=>JSON.parse(String(call[0]))).filter(v=>v.event==="provider.route");
 expect(decisions.map(v=>v.outcome)).toEqual(["attempt","model","excluded_by_budget","attempt","selected"]);
 expect(decisions.every(v=>v.requestId===input.requestId)).toBe(true);
 expect(decisions.map(v=>v.rank)).toEqual([1,1,2,3,3]);
 expect(decisions.every(v=>v.freeOnly && v.elapsedMs >= 0 && v.stage === "chat")).toBe(true);
 expect(decisions[2].pricing).toBe("metered");
 expect(JSON.stringify(decisions)).not.toMatch(/Hello|test-key/);
 expect(transport).toHaveBeenCalledTimes(2);
 }finally{log.mockRestore()}
});
