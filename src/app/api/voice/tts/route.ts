import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logging/logger";
import { fishVoiceId } from "@/lib/voice-catalog";

export const dynamic = "force-dynamic";

const TTS_TIMEOUT_MS = 20_000;
const MAX_BODY_BYTES = 64 * 1024;
const FISH_URL = "https://api.fish.audio/v1/tts";
const FISH_MODEL = "s2.1-pro";
const ALLOWED_ORIGINS = new Set([
  "http://localhost:3001",
  "http://127.0.0.1:3001",
]);

// Voice IDs live in src/lib/voice-catalog.ts: 3 choices per offered language,
// with a main female voice and two optional voices.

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

  const language = typeof payload.language === "string" ? payload.language : undefined;
  const requestedVoice = typeof payload.voice === "string" ? payload.voice : undefined;

  const fishKey = env.FISH_AUDIO_API_KEY?.trim();
  if (!fishKey) {
    logger.warn("voice.tts_key_missing");
    return NextResponse.json({ error: "tts_not_configured" }, { status: 503 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(FISH_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${fishKey}`,
        "Content-Type": "application/json",
        model: FISH_MODEL,
      },
      body: JSON.stringify({
        text: input,
        reference_id: fishVoiceId(language, requestedVoice),
        format: "mp3",
        mp3_bitrate: 128,
        latency: "normal",
      }),
      signal: AbortSignal.timeout(TTS_TIMEOUT_MS),
    });
  } catch (error) {
    logger.error("voice.tts_fish_call_failed", { error });
    return NextResponse.json({ error: "tts_unavailable" }, { status: 502 });
  }

  if (upstream.ok) {
    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "private, no-store",
        "X-Voice-Source": "fish-audio",
      },
    });
  }

  const detail = await upstream.text().catch(() => "");
  logger.error("voice.tts_fish_error", { status: upstream.status, detail: detail.slice(0, 300) });

  if (upstream.status === 429) {
    return NextResponse.json({ error: "tts_rate_limited" }, { status: 429 });
  }
  if (upstream.status === 401 || upstream.status === 402 || upstream.status === 403) {
    return NextResponse.json({ error: "tts_not_configured" }, { status: 503 });
  }
  return NextResponse.json({ error: "tts_unavailable" }, { status: 502 });
}
