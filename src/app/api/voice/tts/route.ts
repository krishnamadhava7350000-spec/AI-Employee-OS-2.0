import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logging/logger";

export const dynamic = "force-dynamic";

const TTS_TIMEOUT_MS = 20_000;
const MAX_BODY_BYTES = 64 * 1024;
const ALLOWED_ORIGINS = new Set([
  "http://localhost:3001",
  "http://127.0.0.1:3001",
]);

function isAllowedOrigin(origin: string | null) {
  if (!origin) return false;
  try {
    const url = new URL(origin);
    return ALLOWED_ORIGINS.has(url.origin);
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const env = getServerEnv();

  const origin = request.headers.get("origin");
  if (!isAllowedOrigin(origin)) {
    return NextResponse.json({ error: "origin_not_allowed" }, { status: 403 });
  }

  const body = await request.text().catch(() => null);
  if (typeof body !== "string") {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  if (new Blob([body]).size > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "body_too_large" }, { status: 413 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const input = typeof payload.input === "string" ? payload.input.trim() : "";
  if (input.length < 1 || input.length > 1200) {
    return NextResponse.json({ error: "input_out_of_range" }, { status: 400 });
  }

  const model = typeof payload.model === "string" && payload.model.trim().length > 0
    ? payload.model.trim()
    : "heygen/heygen-voice-1-turbo:free";

  const voice = payload.voice;
  const responseFormat = payload.response_format ?? "pcm";
  const speed = payload.speed;

  // Accept either an OpenRouter key or the Experiential gateway key in Bearer form.
  const apiKey = env.OPENROUTER_API_KEY?.trim() ?? env.EXPLABS_API_KEY?.trim();
  if (!apiKey) {
    logger.warn("voice.tts_key_missing");
    return NextResponse.json({ error: "tts_not_configured" }, { status: 503 });
  }

  const ttsUrl = "https://openrouter.ai/api/v1/audio/speech";
  const ttsBody: Record<string, unknown> = { model, input, response_format: responseFormat };
  if (typeof voice === "string" && voice.trim().length > 0) ttsBody.voice = voice.trim();
  if (typeof speed === "number" && isFinite(speed)) ttsBody.speed = speed;

  let upstream: Response;
  try {
    upstream = await fetch(ttsUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(ttsBody),
      signal: AbortSignal.timeout(TTS_TIMEOUT_MS),
    });
  } catch (error) {
    logger.error("voice.tts_call_failed", { error });
    return NextResponse.json({ error: "tts unavailable" }, { status: 502 });
  }

  if (!upstream.ok) {
    let detail = "";
    try {
      detail = await upstream.text().catch(() => "");
    } catch {
      detail = "";
    }
    logger.error("voice.tts_upstream_error", { status: upstream.status, detail: detail.slice(0, 300) });
    if (upstream.status === 401 || upstream.status === 402 || upstream.status === 403) {
      return NextResponse.json({ error: "tts not configured" }, { status: 503 });
    }
    return NextResponse.json({ error: "tts unavailable" }, { status: 502 });
  }

  const mediaType =
    responseFormat === "mp3"
      ? "audio/mpeg"
      : responseFormat === "wav"
        ? "audio/wav"
        : "audio/pcm";

  return new NextResponse(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": mediaType,
      "Cache-Control": "private, no-store",
      "X-Voice-Source": "openrouter",
    },
  });
}
