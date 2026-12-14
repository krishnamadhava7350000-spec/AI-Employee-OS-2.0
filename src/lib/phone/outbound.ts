import "server-only";

import { createHash, createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { legIdSchema } from "./events";

export function indianMobile(raw: string): string | undefined {
  const compact = raw.trim().replace(/[\s()-]/g, "");
  const local = compact.replace(/^(?:\+91|0091|91|0)(?=[6-9]\d{9}$)/, "");
  if (/^[6-9]\d{9}$/.test(local)) return "+91" + local;
}

const settings = z.object({
  organization: z.uuid(), employee: z.uuid(),
  account: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  key: z.string().min(1), token: z.string().min(1),
  line: z.string().min(1), password: z.string().min(32),
  origin: z.url({ protocol: /^https$/ }),
});

export function outboundCarrierSettings() {
  const parsed = settings.safeParse({
    organization: process.env.EXOTEL_ORGANIZATION_ID, employee: process.env.EXOTEL_EMPLOYEE_ID,
    account: process.env.EXOTEL_ACCOUNT_SID, key: process.env.EXOTEL_API_KEY,
    token: process.env.EXOTEL_API_TOKEN, line: process.env.EXOTEL_OUTBOUND_EXOPHONE,
    password: process.env.EXOTEL_INBOUND_WEBHOOK_PASSWORD, origin: process.env.EXOTEL_OUTBOUND_WEBHOOK_ORIGIN,
  });
  if (!parsed.success) return;
  const origin = new URL(parsed.data.origin);
  if (origin.username || origin.password || origin.hash || origin.search || origin.pathname !== "/") return;
  return parsed.data;
}

export function outboundDialEnabled() {
  if (process.env.EXOTEL_ENABLE_OUTBOUND_CALLS !== "true") return;
  const signingKey = process.env.EXOTEL_MEDIA_SIGNING_KEY;
  const bridgeKey = process.env.PHONE_SPEECH_BRIDGE_KEY;
  const media = z.url({ protocol: /^wss$/ }).safeParse(process.env.EXOTEL_MEDIA_WSS_ORIGIN);
  if (!media.success || !signingKey || signingKey.length < 32 || !bridgeKey || bridgeKey.length < 32 || signingKey === bridgeKey) return;
  const url = new URL(media.data);
  if (url.username || url.password || url.hash || url.search || url.pathname !== "/") return;
  return outboundCarrierSettings();
}

type Carrier = z.infer<typeof settings>;
type Attempt = { id: string; number: string };
type AcceptedEvent = { leg: string; status: string; at: string };
const acceptanceSchema = z.union([
  z.object({ leg_sid: legIdSchema }),
  z.object({ data: z.object({ leg_sid: legIdSchema }) }).transform(({ data }) => data),
]);

function attemptFields(carrier: Carrier, attempt: Attempt) {
  return {
    p_id: attempt.id, p_org: carrier.organization, p_employee: carrier.employee,
    p_digest: createHmac("sha256", carrier.password).update(attempt.number).digest("hex"),
  };
}

export async function recordOutboundEvent(
  service: SupabaseClient, carrier: Carrier, attempt: Attempt, event: AcceptedEvent,
) {
  const { data, error } = await service.rpc("record_outbound_phone", {
    ...attemptFields(carrier, attempt), p_state: "accepted",
    p_leg: event.leg, p_status: event.status, p_at: event.at,
  });
  if (error) throw new Error("Could not record outbound event.");
  return data === true;
}

function postLeg(carrier: Carrier, path: string, body: object) {
  return fetch(`https://cpaas-api.in.exotel.com/v2/accounts/${carrier.account}/legs${path}`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(7000),
    headers: { authorization: "Basic " + Buffer.from(carrier.key + ":" + carrier.token).toString("base64"),
      "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function startRequestedCallback(service: SupabaseClient, carrier: Carrier, attempt: Attempt, actor: string) {
  const fields = attemptFields(carrier, attempt);
  const { data, error } = await service.rpc("reserve_outbound_phone", { ...fields, p_actor: actor });
  if (error) return "unavailable";
  if (data !== true) return "duplicate";

  const check = await service.rpc("screen_requested_callback", {
    ...fields, p_actor: actor,
    p_lookup: createHash("sha256").update(carrier.organization.toLowerCase() + "/" + attempt.number).digest("hex"),
  });
  if (check.error) return "unavailable";
  if (check.data === "suppressed") return "suppressed";
  if (check.data !== "permitted") return "unavailable";

  const eventUrl = new URL("/api/phone/exotel/outbound", carrier.origin);
  eventUrl.searchParams.set("attempt", attempt.id);
  let state = "uncertain";
  let leg: string | undefined;
  try {
    const response = await postLeg(carrier, "", {
      contact_uri: attempt.number, exophone: carrier.line, leg_event_endpoint: eventUrl.href,
      network_type: "pstn", time_limit: 300,
    });
    if (response.ok) leg = acceptanceSchema.parse(await response.json()).leg_sid;
    else if (response.status >= 400 && response.status < 500 && response.status !== 408) state = "rejected";
  } catch {
    // A timeout or invalid success payload can follow a successful dial.
  }
  try {
    if (leg && await recordOutboundEvent(service, carrier, attempt, { leg, status: "ringing", at: new Date().toISOString() })) {
      return "accepted";
    }
    const { data: saved, error: failure } = await service.rpc("record_outbound_phone", { ...fields, p_state: state });
    return failure || saved !== true ? "uncertain" : state;
  } catch {
    return "uncertain";
  }
}

export async function hangupRequestedCallback(service: SupabaseClient, carrier: Carrier, leg: string) {
  const { data, error } = await service.rpc("claim_phone_hangup", {
    p_org: carrier.organization, p_employee: carrier.employee, p_leg: leg,
  });
  if (error) throw new Error("Could not record hangup request.");
  let outcome: "accepted" | "rejected" | "uncertain" | null = null;
  if (data === true) {
    try {
      const response = await postLeg(carrier, `/${leg}/actions/hangup`, {});
      outcome = response.ok ? "accepted" : response.status >= 400 && response.status < 500 &&
        response.status !== 408 ? "rejected" : "uncertain";
    } catch {
      outcome = "uncertain";
    }
  }
  const saved = await service.rpc("phone_hangup_outcome", {
    p_org: carrier.organization, p_employee: carrier.employee, p_leg: leg, p_result: outcome,
  });
  if (saved.error || saved.data !== "accepted") throw new Error("Carrier hangup status unconfirmed.");
}
