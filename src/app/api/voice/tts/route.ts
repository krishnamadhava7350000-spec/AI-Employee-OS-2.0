import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logging/logger";

export const dynamic = "force-dynamic";

const TTS_TIMEOUT_MS = 20_000;
const MAX_BODY_BYTES = 64 * 1024;
const TTS_URL = "https://openrouter.ai/api/v1/audio/speech";
const DEFAULT_MODEL = "heygen/heygen-voice-1-turbo:free";
const DEFAULT_VOICE = "nadine";
const FISH_URL = "https://api.fish.audio/v1/tts";
const FISH_MODEL = "s1";
// Female Fish Audio voices per language. English, Hindi and Tamil use HeyGen above.
// bn and or have no Fish Official voice, so they use a public native female voice.
const FISH_VOICES: Record<string, string> = {
  te: "37eadcf844804e9b83d7fc931368114e", // Sravani, Fish Official
  kn: "86e2003b9e864c40992f941139e63f4c", // Chaitra, Fish Official
  ml: "3e378c8d80dd459fb2bde2d0199077c3", // Athira, Fish Official
  mr: "4c7b5fd24ef741f19cfc9507a0455616", // Sai, Fish Official
  bn: "119724370a4a4ad18e28bac07cfa7fa8", // Nusrat, Fish Official
  pa: "c802b310ae2441cd8e72d77afc382e56", // Simran, Fish Official
  or: "3292492298164a75849451621ab6b9dd", // Young Odia female voice
};
const FISH_DEFAULT_VOICE = "933563129e564b19a115bedd57b7406a"; // Sarah

function fishVoiceFor(language: string | undefined) {
  const base = language?.trim().toLowerCase().split(/[-_]/)[0] ?? "";
  return FISH_VOICES[base] ?? FISH_DEFAULT_VOICE;
}
const ALLOWED_ORIGINS = new Set([
  "http://localhost:3001",
  "http://127.0.0.1:3001",
]);

function isLanguageUnsupported(status: number, detail: string) {
  return status === 400 && /does not support the detected language|language is not a supported language/i.test(detail);
}

function isRateLimited(status: number, detail: string) {
  return status === 429 || /rate limit exceeded/i.test(detail);
}

function isAllowedOrigin(origin: string | null) {
  if (!origin) return false;
  try {
    const url = new URL(origin);
    return ALLOWED_ORIGINS.has(url.origin);
  } catch {
    return false;
  }
}

async function speakWithFish(apiKey: string, input: string, voiceId: string): Promise<Response | null> {
  let upstream: Response;
  try {
    upstream = await fetch(FISH_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        model: FISH_MODEL,
      },
      body: JSON.stringify({
        text: input,
        reference_id: voiceId,
        format: "mp3",
        mp3_bitrate: 128,
        latency: "normal",
      }),
      signal: AbortSignal.timeout(TTS_TIMEOUT_MS),
    });
  } catch (error) {
    logger.error("voice.tts_fish_call_failed", { error });
    return null;
  }

  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => "");
    logger.error("voice.tts_fish_error", { status: upstream.status, detail: detail.slice(0, 300) });
    return null;
  }

  return new NextResponse(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "private, no-store",
      "X-Voice-Source": "fish-audio",
    },
  });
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
    : DEFAULT_MODEL;

  const voice = typeof payload.voice === "string" && payload.voice.trim().length > 0
    ? payload.voice.trim()
    : (model === DEFAULT_MODEL ? DEFAULT_VOICE : undefined);
  const responseFormat = payload.response_format ?? "pcm";
  const speed = payload.speed;
  const language = typeof payload.language === "string" ? payload.language : undefined;

  // Accept either an OpenRouter key or the Experiential gateway key in Bearer form.
  const apiKey = env.OPENROUTER_API_KEY?.trim() ?? env.EXPLABS_API_KEY?.trim();
  if (!apiKey) {
    logger.warn("voice.tts_key_missing");
    return NextResponse.json({ error: "tts_not_configured" }, { status: 503 });
  }

  const mediaType =
    responseFormat === "mp3"
      ? "audio/mpeg"
      : responseFormat === "wav"
        ? "audio/wav"
        : "audio/pcm";

  const ttsBody: Record<string, unknown> = { model, input, response_format: responseFormat };
  if (voice) ttsBody.voice = voice;
  if (typeof speed === "number" && isFinite(speed)) ttsBody.speed = speed;

  let upstream: Response;
  try {
    upstream = await fetch(TTS_URL, {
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
    return NextResponse.json({ error: "tts_unavailable" }, { status: 502 });
  }

  if (upstream.ok) {
    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": mediaType,
        "Cache-Control": "private, no-store",
        "X-Voice-Source": "openrouter",
      },
    });
  }

  const detail = await upstream.text().catch(() => "");
  logger.error("voice.tts_upstream_error", { model, status: upstream.status, detail: detail.slice(0, 300) });

  if (isRateLimited(upstream.status, detail)) {
    return NextResponse.json({ error: "tts_rate_limited" }, { status: 429 });
  }
  if (isLanguageUnsupported(upstream.status, detail)) {
    const fishKey = env.FISH_AUDIO_API_KEY?.trim();
    if (fishKey) {
      const fishResponse = await speakWithFish(fishKey, input, fishVoiceFor(language));
      if (fishResponse) return fishResponse;
      return NextResponse.json({ error: "tts_unavailable" }, { status: 502 });
    }
    return NextResponse.json({ error: "tts_language_unsupported" }, { status: 422 });
  }
  if (upstream.status === 401 || upstream.status === 402 || upstream.status === 403) {
    return NextResponse.json({ error: "tts_not_configured" }, { status: 503 });
  }
  return NextResponse.json({ error: "tts_unavailable" }, { status: 502 });
}
