import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logging/logger";

export const dynamic = "force-dynamic";

const TTS_TIMEOUT_MS = 20_000;
const MAX_BODY_BYTES = 64 * 1024;
const FISH_URL = "https://api.fish.audio/v1/tts";
const FISH_MODEL = "s2.1-pro";
const ALLOWED_ORIGINS = new Set([
  "http://localhost:3001",
  "http://127.0.0.1:3001",
]);

// Warm female Fish Audio voices, one for each offered language.
// bn and or have no Fish Official voice, so they use a native public voice.
const FISH_VOICES: Record<string, string> = {
  "en-in": "e3cd384158934cc9a01029cd7d278634", // Laura, Fish Official: warm, calm, clear
  "en-us": "e3cd384158934cc9a01029cd7d278634", // Laura, Fish Official: warm, calm, clear
  "hi-in": "fc53c5a8a3fd4e2aaa1d4b7eded7ef3f", // Gentle Hindi Female: soft, warm, gentle
  "te-in": "8248a0215aa341e9978e37f0565b6eac", // Amma: warm, calm, gentle, native Telugu
  "ta-in": "0df3ec0735ae44a5a27c7b0009239210", // Warm, clear native Tamil female voice
  "kn-in": "73e349f449fa41a58f754994ce55ef00", // Komal: warm, relaxed, native Kannada
  "ml-in": "794b458b1605411c9a249d067b7022dd", // Gayatri, Fish Official: clear, empathetic, native Malayalam
  "mr-in": "fbc9e8ecd2bf40eab03f432ca3fd1077", // Calm Marathi female: warm, gentle, native Marathi
  "bn-in": "a776116d6eb04deba4cc5222cad3e6bd", // Soft Bengali female: soft, warm, calm, native Bengali
  "pa-in": "3e9cca3ba8ea4ed58eb8b34e3d83e27a", // Gentle Punjabi voice: smooth, calm, native Punjabi
  "or-in": "3292492298164a75849451621ab6b9dd", // Young Odia female voice: soft, warm, calm
};
const FISH_DEFAULT_VOICE = FISH_VOICES["en-in"];

function fishVoiceFor(language: string | undefined) {
  const code = language?.trim().toLowerCase() ?? "";
  if (FISH_VOICES[code]) return FISH_VOICES[code];
  const base = code.split(/[-_]/)[0];
  const match = Object.keys(FISH_VOICES).find((key) => key.split("-")[0] === base);
  return match ? FISH_VOICES[match] : FISH_DEFAULT_VOICE;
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
        reference_id: fishVoiceFor(language),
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
