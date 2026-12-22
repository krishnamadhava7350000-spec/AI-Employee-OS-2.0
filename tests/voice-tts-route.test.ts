import { afterEach, describe, expect, it, vi } from "vitest";

const envMock = vi.hoisted(() => ({
  FISH_AUDIO_API_KEY: "fish-fixture-key-123" as string | undefined,
}));

vi.mock("@/lib/env", () => ({
  getServerEnv: () => envMock,
}));

vi.mock("@/lib/logging/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { POST } from "@/app/api/voice/tts/route";

function ttsRequest(
  body: unknown,
  { origin = "http://localhost:3001", url = "http://localhost:3001/api/voice/tts" } = {},
) {
  return new Request(url, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  envMock.FISH_AUDIO_API_KEY = "fish-fixture-key-123";
});

describe("POST /api/voice/tts", () => {
  it("calls Fish Audio directly with the warm English voice for Indian English", async () => {
    const mp3 = new Uint8Array([9, 8, 7]);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(mp3, { status: 200, headers: { "Content-Type": "audio/mpeg" } }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(ttsRequest({ input: "Hello.", response_format: "pcm", language: "en-IN" }));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/mpeg");
    expect(response.headers.get("x-voice-source")).toBe("fish-audio");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(mp3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toBe("https://api.fish.audio/v1/tts");
    expect(fetchMock.mock.calls[0]![1].headers.Authorization).toBe("Bearer fish-fixture-key-123");
    expect(fetchMock.mock.calls[0]![1].headers.model).toBe("s3-pro");
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body as string)).toMatchObject({
      text: "Hello.",
      reference_id: "e3cd384158934cc9a01029cd7d278634",
      format: "mp3",
    });
  });

  it("uses Sravani, the clear and sweet native Telugu voice, for Telugu", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(new Uint8Array([1]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(ttsRequest({ input: "నమస్కారం", response_format: "pcm", language: "te-IN" }));

    expect(response.status).toBe(200);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body as string)).toMatchObject({
      reference_id: "dd6199ce73f04bf18b10e1687c8472ed",
    });
  });

  it("uses the selected voice character when it is in the catalog", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(new Uint8Array([1]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(ttsRequest({ input: "నమస్కారం", language: "te-IN", voice: "3fa40f9596bb4f0c8cd1d796eac43fa5" }));

    expect(response.status).toBe(200);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body as string)).toMatchObject({
      reference_id: "3fa40f9596bb4f0c8cd1d796eac43fa5",
    });
  });

  it("falls back to the main language voice for an unknown voice character", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(new Uint8Array([1]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(ttsRequest({ input: "నమస్కారం", language: "te-IN", voice: "not-a-voice" }));

    expect(response.status).toBe(200);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body as string)).toMatchObject({
      reference_id: "dd6199ce73f04bf18b10e1687c8472ed",
    });
  });

  it("accepts a same-origin request on another local port", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(new Uint8Array([1]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(ttsRequest(
      { input: "Hello.", language: "en-IN" },
      { origin: "http://localhost:61194", url: "http://localhost:61194/api/voice/tts" },
    ));

    expect(response.status).toBe(200);
  });

  it("rejects a request from a different origin", async () => {
    const response = await POST(ttsRequest(
      { input: "Hello.", language: "en-IN" },
      { origin: "https://example.org" },
    ));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "origin_not_allowed" });
  });

  it("returns 503 when the Fish Audio key is missing", async () => {
    envMock.FISH_AUDIO_API_KEY = undefined;
    const response = await POST(ttsRequest({ input: "Hello.", language: "en-IN" }));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "tts_not_configured" });
  });

  it("maps a Fish Audio rate limit to 429", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response("too many requests", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(ttsRequest({ input: "Hello.", language: "hi-IN" }));

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "tts_rate_limited" });
  });

  it("returns 502 when Fish Audio fails", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response("bad gateway", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(ttsRequest({ input: "Hello.", language: "ta-IN" }));

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "tts_unavailable" });
  });
});
