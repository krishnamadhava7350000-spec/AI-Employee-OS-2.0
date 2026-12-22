import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logging/logger";
import { fishVoiceId } from "@/lib/voice-catalog";

export const dynamic = "force-dynamic";

const TTS_TIMEOUT_MS = 20_000;
const MAX_BODY_BYTES = 64 * 1024;
const FISH_URL = "https://api.fish.audio/v1/tts";
const FISH_MODEL = "s3-pro";

// Voice IDs live in src/lib/voice-catalog.ts: 3 choices per offered language,
// with a main female voice and two optional voices.

// Accept only same-origin requests on the current host, so local ports and the
// deployed site work without a fixed allowlist.
function isAllowedOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const requestUrl = new URL(request.url);
    const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim()
      || request.headers.get("host") || requestUrl.host;
    const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim()
      || requestUrl.protocol.replace(":", "");
    return new URL(origin).origin === `${protocol}://${host}`;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const env = getServerEnv();

  if (!isAllowedOrigin(request)) {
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
