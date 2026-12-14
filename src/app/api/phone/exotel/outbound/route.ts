import { after } from "next/server";
import { z } from "zod";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { eventEnvelope, statusFor } from "@/lib/phone/events";
import { hasPhoneAuthorization, readPhoneBody } from "@/lib/phone/http";
import { indianMobile, outboundCarrierSettings, recordOutboundEvent } from "@/lib/phone/outbound";
import { reserveAudioStart } from "@/lib/phone/start-audio";

export async function POST(request: Request) {
  const carrier = outboundCarrierSettings();
  if (!carrier) return new Response(null, { status: 503 });
  const expected = "Basic " + Buffer.from("exotel:" + carrier.password).toString("base64");
  if (!hasPhoneAuthorization(request, expected)) return new Response(null, { status: 401 });

  const attempt = z.uuid().safeParse(new URL(request.url).searchParams.get("attempt"));
  const body = await readPhoneBody(request);
  if ("status" in body) return new Response(null, { status: body.status });
  const event = eventEnvelope.safeParse(body.payload);
  if (!attempt.success || !event.success || event.data.event_sid !== request.headers.get("x-exotel-event-sid")) {
    return new Response(null, { status: 400 });
  }
  const { data, event_name, event_timestamp } = event.data;
  if (data.account_sid !== carrier.account || data.exophone !== carrier.line ||
      (data.direction && !["outbound", "outgoing", "outbound-api"].includes(data.direction))) {
    return new Response(null, { status: 403 });
  }
  const status = event_name === "leg_connecting" ? "connecting" : event_name === "leg_incoming" ? null : statusFor(event_name, data.terminal_status);
  if (!status) return new Response(null, { status: 200 });
  const number = indianMobile(data.contact_uri ?? "");
  if (!number) return new Response(null, { status: 400 });
  try {
    const service = createSupabaseServiceClient();
    const saved = await recordOutboundEvent(service, carrier, { id: attempt.data, number }, {
      leg: data.leg_sid, status, at: event_timestamp,
    });
    if (!saved) return new Response(null, { status: 404 });
    if (status === "answered") {
      const dispatch = await reserveAudioStart(service, carrier, data.leg_sid, "outbound");
      if (dispatch) after(dispatch);
    }
    return new Response(null, { status: 200 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
