import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

const bindingSchema = z.object({
  organization: z.uuid(),
  employee: z.uuid(),
  account: z.string().min(1),
  line: z.string().min(1),
  password: z.string().min(32),
});

const envelope = z.object({
  event_sid: z.string().min(1).max(128),
  event_name: z.string(),
  event_timestamp: z.iso.datetime({ offset: true }),
  data: z.object({
    account_sid: z.string(),
    exophone: z.string(),
    leg_sid: z.string().min(1).max(128),
    direction: z.string().optional(),
    terminal_status: z.string().nullish(),
  }),
});

function statusFor(name: string, terminal?: string | null) {
  switch (name) {
    case "leg_incoming":
    case "leg_ringing": return "ringing";
    case "leg_answered": return "answered";
    case "leg_failed_to_create": return "failed";
    case "leg_terminated":
      if (terminal === "no-answer") return "no_answer";
      if (terminal === "busy" || terminal === "failed" || terminal === "completed") return terminal;
      return "ended";
    default: return null;
  }
}

const MAX_BYTES = 16 * 1024;

export async function POST(request: Request) {
  const binding = bindingSchema.safeParse({
    organization: process.env.EXOTEL_ORGANIZATION_ID,
    employee: process.env.EXOTEL_EMPLOYEE_ID,
    account: process.env.EXOTEL_ACCOUNT_SID,
    line: process.env.EXOTEL_INBOUND_EXOPHONE,
    password: process.env.EXOTEL_INBOUND_WEBHOOK_PASSWORD,
  });
  if (!binding.success) return new Response(null, { status: 503 });
  const config = binding.data;
  const expected = "Basic " + Buffer.from("exotel:" + config.password).toString("base64");
  const digest = (text: string) => createHash("sha256").update(text).digest();
  if (!timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(expected))) {
    return new Response(null, { status: 401 });
  }
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    return new Response(null, { status: 415 });
  }

  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });
  let total = 0;
  const chunks: Uint8Array[] = [];
  let payload: unknown;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_BYTES) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      chunks.push(value);
    }
    payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return new Response(null, { status: 400 });
  } finally {
    reader.releaseLock();
  }

  const parsed = envelope.safeParse(payload);
  if (!parsed.success) return new Response(null, { status: 400 });
  const event = parsed.data;
  if (event.event_sid !== request.headers.get("x-exotel-event-sid")) {
    return new Response(null, { status: 400 });
  }
  if (event.data.account_sid !== config.account || event.data.exophone !== config.line ||
      (event.data.direction && !["inbound", "incoming"].includes(event.data.direction))) {
    return new Response(null, { status: 403 });
  }

  const status = statusFor(event.event_name, event.data.terminal_status);
  if (status) {
    try {
      const { error } = await createSupabaseServiceClient().rpc("record_phone_call_event", {
        p_organization_id: config.organization,
        p_employee_id: config.employee,
        p_carrier: "exotel-leg",
        p_carrier_call_id: event.data.leg_sid,
        p_direction: "inbound",
        p_status: status,
        p_occurred_at: event.event_timestamp,
        p_duration_seconds: null,
      });
      if (error) return new Response(null, { status: 503 });
    } catch {
      return new Response(null, { status: 503 });
    }
  }
  return new Response(null, { status: 200 });
}
