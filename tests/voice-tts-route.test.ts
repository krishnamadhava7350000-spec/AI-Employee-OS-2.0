import { afterEach, describe, expect, it, vi } from "vitest";

const envMock = vi.hoisted(() => ({
  OPENROUTER_API_KEY: "fixture-key",
  FISH_AUDIO_API_KEY: undefined as string | undefined,
}));

vi.mock("@/lib/env", () => ({
  getServerEnv: () => envMock,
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

function heygenRejectsLanguage(language: string) {
  return new Response(JSON.stringify({
    error: { message: `The selected speech model does not support the detected language (${language})` },
  }), { status: 400 });
}

afterEach(() => {
  vi.unstubAllGlobals();
  envMock.FISH_AUDIO_API_KEY = undefined;
});

describe("POST /api/voice/tts", () => {
  it("speaks with the HeyGen nadine voice and returns audio", async () => {
    const pcm = new Uint8Array([1, 2, 3, 4]);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(pcm, { status: 200, headers: { "Content-Type": "audio/pcm;rate=44100;channels=1" } }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(ttsRequest({ input: "வணக்கம்", response_format: "pcm", language: "ta-IN" }));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/pcm");
    expect(response.headers.get("x-voice-source")).toBe("openrouter");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(pcm);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0]![1].body as string);
    expect(body).toMatchObject({ model: "heygen/heygen-voice-1-turbo:free", voice: "nadine" });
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

  it("uses the native Telugu Fish voice when HeyGen rejects Telugu", async () => {
    envMock.FISH_AUDIO_API_KEY = "fish-fixture-key-123";
    const mp3 = new Uint8Array([9, 8, 7]);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(heygenRejectsLanguage("te"))
      .mockResolvedValueOnce(new Response(mp3, { status: 200, headers: { "Content-Type": "audio/mpeg" } }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(ttsRequest({ input: "నమస్కారం", response_format: "pcm", language: "te-IN" }));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/mpeg");
    expect(response.headers.get("x-voice-source")).toBe("fish-audio");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(mp3);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]![0])).toBe("https://api.fish.audio/v1/tts");
    expect(fetchMock.mock.calls[1]![1].headers.Authorization).toBe("Bearer fish-fixture-key-123");
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body as string)).toMatchObject({
      text: "నమస్కారం",
      reference_id: "37eadcf844804e9b83d7fc931368114e",
      format: "mp3",
    });
  });

  it("uses the Sarah voice when no language is sent", async () => {
    envMock.FISH_AUDIO_API_KEY = "fish-fixture-key-123";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(heygenRejectsLanguage("te"))
      .mockResolvedValueOnce(new Response(new Uint8Array([1]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(ttsRequest({ input: "నమస్కారం", response_format: "pcm" }));

    expect(response.status).toBe(200);
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body as string)).toMatchObject({
      reference_id: "933563129e564b19a115bedd57b7406a",
    });
  });

  it("returns 422 when HeyGen rejects the language and no Fish Audio key is set", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(heygenRejectsLanguage("te"));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(ttsRequest({ input: "నమస్కారం", response_format: "pcm", language: "te-IN" }));

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "tts_language_unsupported" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
