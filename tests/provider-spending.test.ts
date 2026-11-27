import { afterEach, describe, expect, it, vi } from "vitest";
import { createExperientialProvider } from "@/lib/providers/experiential";
import { getProviderStatus } from "@/lib/providers";
import { parseKeySpendLimit } from "@/lib/providers/spending";

const config = { apiKey: "fixture-only", dimensions: 1536, model: "gpt-6-luna", embeddingModel: "fixture-embeddings" };
const chat = { messages: [], requestId: "fixture" };
const keyStatus = (limit: number | null, remaining: number | null) => Response.json({ data: { limit, limit_remaining: remaining } });
const chatReply = () => Response.json({ choices: [{ message: { content: "Hello" } }] });

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("Experiential spending policy", () => {
  it("requires a positive verified gateway budget before a paid-capable dispatch", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(keyStatus(5, 4)).mockResolvedValueOnce(chatReply());
    vi.stubGlobal("fetch", fetcher);
    const provider = createExperientialProvider({ ...config, maximumSpendUsd: 5 });
    expect((await provider.generateChat!(chat)).text).toBe("Hello");
    expect(fetcher.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
      ["https://api.experientiallabs.ai/api/v1/key", "GET"],
      ["https://api.experientiallabs.ai/v1/chat/completions", "POST"],
    ]);
  });

  it.each([
    [null, null, /verifiable spending cap/], [5, null, /verifiable spending cap/], [5, 6, /verifiable spending cap/],
    [6, 3, /exceeds/], [5, 0, /no remaining budget/], [5, -1, /no remaining budget/], [0, 0, /no remaining budget/],
  ])("blocks uncapped, oversized or exhausted keys (%s, %s)", async (limit, remaining, expected) => {
    const fetcher = vi.fn().mockResolvedValueOnce(keyStatus(limit, remaining));
    vi.stubGlobal("fetch", fetcher);
    const provider = createExperientialProvider({ ...config, maximumSpendUsd: 5 });
    await expect(provider.generateChat!(chat)).rejects.toMatchObject({ publicMessage: expect.stringMatching(expected) });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("GET");
  });

  it("blocks unreachable budget reads and non-gateway endpoints", async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
    vi.stubGlobal("fetch", fetcher);
    await expect(createExperientialProvider({ ...config, maximumSpendUsd: 5 }).generateChat!(chat)).rejects.toMatchObject({
      publicMessage: expect.stringContaining("could not be verified"),
    });
    const custom = createExperientialProvider({ ...config, baseUrl: "https://example.test/v1", maximumSpendUsd: 5 });
    await expect(custom.embed!({ texts: ["fixture"], requestId: "fixture" })).rejects.toMatchObject({
      publicMessage: expect.stringContaining("official Experiential Labs gateway"),
    });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("dispatches a free-only chat alias through the official gateway and blocks embeddings and base aliases", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(chatReply());
    vi.stubGlobal("fetch", fetcher);
    const free = createExperientialProvider({ ...config, model: "gpt-6-luna:free", maximumSpendUsd: 0 });
    expect((await free.generateChat!(chat)).text).toBe("Hello");
    await expect(free.embed!({ texts: ["fixture"], requestId: "fixture" })).rejects.toMatchObject({ code: "configuration" });
    await expect(createExperientialProvider({ ...config, maximumSpendUsd: 0 }).generateChat!(chat)).rejects.toMatchObject({ code: "configuration" });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://api.experientiallabs.ai/v1/chat/completions");
    expect(JSON.parse(fetcher.mock.calls[0]?.[1]?.body).model).toBe("gpt-6-luna:free");
  });

  it("preserves existing behavior when the app ceiling is unset and rejects malformed amounts", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(chatReply());
    vi.stubGlobal("fetch", fetcher);
    await createExperientialProvider(config).generateChat!(chat);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(parseKeySpendLimit(undefined)).toBeUndefined();
    expect(parseKeySpendLimit("0.000")).toBe(0);
    expect(parseKeySpendLimit("2.75")).toBe(2.75);
    for (const bad of ["-5", "5e2", "$5", "NaN"]) expect(parseKeySpendLimit(bad)).toBeNull();
    vi.stubEnv("EXPLABS_API_KEY", "fixture-only");
    vi.stubEnv("EXPLABS_MAX_KEY_SPEND_USD", "invalid");
    expect(getProviderStatus()).toMatchObject({ mode: "disabled", indexingAllowed: false });
  });
});
