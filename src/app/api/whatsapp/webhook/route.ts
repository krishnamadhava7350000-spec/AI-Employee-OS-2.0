import { createHmac } from "node:crypto";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import {
  messageBatch, secureEqual, textReply, webhookEnvelope, whatsappDigest, whatsappWebhookSettings,
} from "@/lib/whatsapp/meta";

// Meta batches webhook notifications up to 3 MB.
const maxBody = 3 * 1024 * 1024;

export async function GET(request: Request) {
  const config = whatsappWebhookSettings();
  if (!config) return new Response(null, { status: 503 });
  const query = new URL(request.url).searchParams;
  const challenge = query.get("hub.challenge") ?? "";
  if (query.get("hub.mode") !== "subscribe" ||
      !secureEqual(query.get("hub.verify_token") ?? "", config.verifyToken)) {
    return new Response(null, { status: 403 });
  }
  if (!/^\d{1,80}$/.test(challenge)) return new Response(null, { status: 400 });
  return new Response(challenge, { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const config = whatsappWebhookSettings();
  if (!config) return new Response(null, { status: 503 });
  const proof = request.headers.get("x-hub-signature-256") ?? "";
  if (!/^sha256=[a-f0-9]{64}$/.test(proof)) return new Response(null, { status: 401 });
  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });

  const chunks: Uint8Array[] = [];
  const hash = createHmac("sha256", config.appSecret);
  let size = 0;
  let body: unknown;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBody) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      hash.update(value);
      chunks.push(value);
    }
    if (!secureEqual(proof, "sha256=" + hash.digest("hex"))) return new Response(null, { status: 401 });
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return new Response(null, { status: 400 });
  } finally {
    reader.releaseLock();
  }

  const parsed = webhookEnvelope.safeParse(body);
  if (!parsed.success) return new Response(null, { status: 400 });
  try {
    let retry = false;
    for (const entry of parsed.data.entry) {
      if (entry.id !== config.account) continue;
      for (const update of entry.changes) {
        if (update.field !== "messages") continue;
        const batch = messageBatch.safeParse(update.value);
        if (!batch.success || batch.data.metadata.phone_number_id !== config.phone) continue;
        for (const input of batch.data.messages ?? []) {
          const reply = textReply.safeParse(input);
          if (!reply.success) continue;
          const { from, id, context, text } = reply.data;
          const result = await createSupabaseServiceClient().rpc("record_whatsapp_reply", {
            p_org: config.organization, p_phone: config.phone, p_digest: whatsappDigest(config.recipientKey, from),
            p_message: id, p_context: context?.id ?? null, p_text: text.body,
          });
          if (result.error || result.data === "retry") retry = true;
        }
      }
    }
    return new Response(null, { status: retry ? 503 : 200 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
