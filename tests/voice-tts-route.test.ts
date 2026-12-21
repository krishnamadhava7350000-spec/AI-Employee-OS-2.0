import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({
  getServerEnv: () => ({ OPENROUTER_API_KEY: "fixture-key" }),
}));

vi.mock("@/lib/logging/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { POST } from "@/app/api/voice/tts/route";

function ttsRequest(body: unknown) {
  return new Request("http://localhost:3001/api/voice/tts", {
    method: "POST",
    headers: { Origin: "http://localhost:3001", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("POST /api/voice/tts", () => {
  it("uses the female Fish Audio voice and falls back to HeyGen when Fish Audio rejects the language", async () => {
    const pcm = new Uint8Array([1, 2, 3, 4]);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { message: "The selected speech model does not support the detected language (te)" },
      }), { status: 400 }))
      .mockResolvedValueOnce(new Response(pcm, { status: 200, headers: { "Content-Type": "audio/pcm;rate=44100;channels=1" } }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(ttsRequest({ input: "నమస్కారం", response_format: "pcm" }));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/pcm");
    expect(response.headers.get("x-voice-source")).toBe("openrouter-fallback");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(pcm);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = JSON.parse(fetchMock.mock.calls[0]![1].body as string);
    const second = JSON.parse(fetchMock.mock.calls[1]![1].body as string);
    expect(first).toMatchObject({
      model: "fish-audio/s2.1-pro-free:free",
      voice: "933563129e564b19a115bedd57b7406a",
    });
    expect(second).toMatchObject({ model: "heygen/heygen-voice-1-turbo:free", voice: "nadine" });
  });

  it("returns 429 with tts_rate_limited when OpenRouter rate limits", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      error: { message: "Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day" },
    }), { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(ttsRequest({ input: "Hello.", response_format: "pcm" }));

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "tts_rate_limited" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns 422 when neither model supports the language", async () => {
    const languageError = JSON.stringify({
      error: { message: "The selected speech model does not support the detected language (as)" },
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(languageError, { status: 400 }))
      .mockResolvedValueOnce(new Response(languageError, { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(ttsRequest({ input: "নমস্কাৰ", response_format: "pcm" }));

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "tts_language_unsupported" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
