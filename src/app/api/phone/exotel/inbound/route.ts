import { eventEnvelope, statusFor } from "@/lib/phone/events";
import { hasPhoneAuthorization, readPhoneBody } from "@/lib/phone/http";
import { after } from "next/server";
import { reserveAudioStart } from "@/lib/phone/start-audio";
import { z } from "zod";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

const bindingSchema = z.object({
  organization: z.uuid(),
  employee: z.uuid(),
  account: z.string().min(1),
  line: z.string().min(1),
  password: z.string().min(32),
});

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
  if (!hasPhoneAuthorization(request, expected)) {
    return new Response(null, { status: 401 });
  }
  const body = await readPhoneBody(request);
  if ("status" in body) return new Response(null, { status: body.status });

  const parsed = eventEnvelope.safeParse(body.payload);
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
      const service = createSupabaseServiceClient();
      const { error } = await service.rpc("record_phone_call_event", {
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
      if (status === "answered") {
        const dispatch = await reserveAudioStart(service, config, event.data.leg_sid);
        if (dispatch) after(dispatch);
      }
    } catch {
      return new Response(null, { status: 503 });
    }
  }
  return new Response(null, { status: 200 });
}
