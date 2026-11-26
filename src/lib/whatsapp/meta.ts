import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

const metaId = z.string().regex(/^\d{1,30}$/);
const settings = z.object({
  organization: z.uuid(),
  account: metaId,
  phone: metaId,
  appSecret: z.string().min(32),
  verifyToken: z.string().min(32),
  recipientKey: z.string().min(32),
});

export function whatsappWebhookSettings() {
  const parsed = settings.safeParse({
    organization: process.env.WHATSAPP_ORGANIZATION_ID,
    account: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID,
    phone: process.env.WHATSAPP_PHONE_NUMBER_ID,
    appSecret: process.env.WHATSAPP_APP_SECRET,
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN,
    recipientKey: process.env.WHATSAPP_RECIPIENT_HASH_KEY,
  });
  if (parsed.success) return parsed.data;
}

const sending = z.object({
  token: z.string().min(1),
  version: z.string().regex(/^v\d{1,2}\.\d{1,2}$/),
  template: z.string().regex(/^[a-z0-9_]{1,512}$/),
  language: z.string().regex(/^[a-z]{2,3}(?:_[A-Z]{2})?$/),
});

export function whatsappSendingSettings() {
  if (process.env.WHATSAPP_ENABLE_FOLLOWUPS !== "true") return;
  const webhook = whatsappWebhookSettings();
  const parsed = sending.safeParse({
    token: process.env.WHATSAPP_ACCESS_TOKEN,
    version: process.env.WHATSAPP_API_VERSION,
    template: process.env.WHATSAPP_FOLLOWUP_TEMPLATE,
    language: process.env.WHATSAPP_FOLLOWUP_LANGUAGE,
  });
  if (webhook && parsed.success) return { ...webhook, ...parsed.data };
}

export function whatsappNumber(text: string) {
  const compact = text.trim().replace(/[\s()-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(compact) ? compact.slice(1) : undefined;
}

export function secureEqual(actual: string, expected: string) {
  const value = Buffer.from(actual);
  const proof = Buffer.from(expected);
  return value.length === proof.length && timingSafeEqual(value, proof);
}

export function whatsappDigest(key: string, number: string) {
  return createHmac("sha256", key).update(number).digest("hex");
}

const providerId = z.string().min(1).max(256);
const accepted = z.object({ messages: z.tuple([z.object({ id: providerId })]) });

type SendConfig = NonNullable<ReturnType<typeof whatsappSendingSettings>>;
export async function sendWhatsAppFollowup(
  service: SupabaseClient,
  config: SendConfig,
  handoff: string,
  actor: string,
  recipient: string,
) {
  const fields = { p_id: handoff, p_org: config.organization };
  const reservation = await service.rpc("reserve_whatsapp_followup", {
    ...fields, p_actor: actor, p_phone: config.phone, p_digest: whatsappDigest(config.recipientKey, recipient),
  });
  if (reservation.error) return "unavailable";
  if (reservation.data !== true) return "ineligible";

  let state = "uncertain";
  let message: string | undefined;
  try {
    const response = await fetch(`https://graph.facebook.com/${config.version}/${config.phone}/messages`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { Authorization: "Bearer " + config.token, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp", recipient_type: "individual", to: recipient,
        type: "template", template: { name: config.template, language: { code: config.language } },
      }),
    });
    if (response.ok) {
      message = accepted.parse(await response.json()).messages[0].id;
      state = "accepted";
    } else if (response.status >= 400 && response.status < 500 && response.status !== 408) state = "rejected";
  } catch {
    // A transport failure does not establish whether Meta accepted the send.
  }
  try {
    const saved = await service.rpc("finish_whatsapp_followup", {
      ...fields, p_state: state, p_message: message ?? null,
    });
    return saved.error || saved.data !== true ? "uncertain" : state;
  } catch {
    return "uncertain";
  }
}

export const webhookEnvelope = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(z.object({
    id: metaId,
    changes: z.array(z.object({ field: z.string(), value: z.unknown() })),
  })),
});

export const messageBatch = z.object({
  metadata: z.object({ phone_number_id: metaId }),
  messages: z.array(z.unknown()).optional(),
});

export const textReply = z.object({
  type: z.literal("text"),
  id: providerId,
  from: z.string().regex(/^[1-9]\d{7,14}$/),
  context: z.object({ id: providerId.optional() }).optional(),
  text: z.object({ body: z.string().trim().min(1).max(4096) }),
});
