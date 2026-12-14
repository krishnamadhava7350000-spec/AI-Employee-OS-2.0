import { getOrganizationContext } from "@/lib/auth/session";
import { canManageOrganization } from "@/lib/auth/roles";
import { briefSpeechUrl } from "@/lib/brief-speech";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { consumeRateLimit } from "@/lib/security/rate-limit";

const headers = { "Cache-Control": "private, no-store" };
const refuse = (status: number) => new Response(null, { status, headers });

async function bounded(body: ReadableStream<Uint8Array> | null, limit: number) {
  const reader = body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(limit);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return bytes.slice(0, offset);
      if (value.length > limit - offset) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, offset);
      offset += value.length;
    }
  } finally {
    reader.releaseLock();
  }
}

// Only raw signed little-endian mono samples from the browser. Construct the
// container here so private filenames and arbitrary metadata cannot go upstream.
function wav(pcm: Uint8Array<ArrayBuffer>) {
  const head = Buffer.alloc(44);
  head.write("RIFF");
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(16000, 24);
  head.writeUInt32LE(32000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(pcm.length, 40);
  return new Blob([head, pcm], { type: "audio/wav" });
}

export async function POST(request: Request) {
  const url = briefSpeechUrl();
  if (!url) return refuse(404);
  try {
    if (request.headers.get("origin") !== new URL(process.env.NEXT_PUBLIC_SITE_URL || request.url).origin)
      return refuse(403);
    if (request.headers.get("content-type") !== "application/octet-stream") return refuse(415);
    const context = await getOrganizationContext();
    if (!context) return refuse(401);
    if (
      !canManageOrganization(context.role) ||
      context.activeOrganization.id !== request.headers.get("x-workspace-id")
    )
      return refuse(403);
    const pcm = await bounded(request.body, 20 * 32000);
    if (!pcm) return refuse(413);
    if (pcm.length < 3200 || pcm.length % 2) return refuse(400);
    const bucket = "brief:" + context.user.id;
    if (!(await consumeRateLimit(createSupabaseServiceClient(), bucket, 6, 60))) return refuse(429);
    const form = new FormData();
    form.append("file", wav(pcm), "brief.wav");
    form.append("language", "te");
    const response = await fetch(url, {
      method: "POST",
      body: form,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return refuse(502);
    }
    const data = await bounded(response.body, 16384);
    if (!data) return refuse(502);
    const { text } = JSON.parse(new TextDecoder().decode(data));
    if (typeof text !== "string" || text.length > 1200 || !/[అ-హ]/u.test(text) || text.includes("<unk>"))
      return refuse(422);
    return Response.json({ text: text.trim() }, { headers });
  } catch {
    return refuse(503);
  }
}
