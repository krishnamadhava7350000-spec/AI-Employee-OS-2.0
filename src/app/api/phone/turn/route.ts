import { getConversationById } from "@/lib/brain/repository";
import { legIdSchema } from "@/lib/phone/events";
import { hangupRequestedCallback, outboundCarrierSettings } from "@/lib/phone/outbound";
import { createHash } from "node:crypto";
import { z } from "zod";
import { runBrain } from "@/lib/brain";
import { callerWantsToEnd, callRehearsalOpening } from "@/lib/brain/call-rehearsal";
import { getEmployee } from "@/lib/data/employees";
import { getOrganizationName } from "@/lib/data/orgs";
import { hasPhoneAuthorization, readPhoneBody } from "@/lib/phone/http";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

const binding = z.object({ organization: z.uuid(), employee: z.uuid(), secret: z.string().min(32) });
const outbound = z.literal("outbound").optional();
const input = z.union([
  z.strictObject({ legId: legIdSchema, hangup: z.literal(true) }),
  z.strictObject({ legId: legIdSchema, direction: outbound, turn: z.literal(0), language: z.literal("te").optional() }),
  z.strictObject({ legId: legIdSchema, direction: outbound, turn: z.number().int().min(1).max(1000), text: z.string().trim().min(1).max(2000) }),
]);
const result = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("generate"), conversationId: z.uuid() }),
  z.object({ kind: z.literal("reply"), text: z.string(), endCall: z.boolean().optional() }),
  z.object({ kind: z.literal("conflict") }),
  z.object({ kind: z.literal("unavailable") }),
]);

export async function POST(request: Request) {
  const config = binding.safeParse({
    organization: process.env.EXOTEL_ORGANIZATION_ID,
    employee: process.env.EXOTEL_EMPLOYEE_ID,
    secret: process.env.PHONE_SPEECH_BRIDGE_KEY,
  });
  if (!config.success) return new Response(null, { status: 503 });
  if (!hasPhoneAuthorization(request, "Bearer " + config.data.secret)) return new Response(null, { status: 401 });
  const body = await readPhoneBody(request);
  if ("status" in body) return new Response(null, { status: body.status });
  const message = input.safeParse(body.payload);
  if (!message.success) return new Response(null, { status: 400 });
  const { legId } = message.data;
  if ("hangup" in message.data) {
    const carrier = outboundCarrierSettings();
    if (carrier?.organization !== config.data.organization || carrier.employee !== config.data.employee) {
      return new Response(null, { status: 503 });
    }
    try {
      await hangupRequestedCallback(createSupabaseServiceClient(), carrier, legId);
      return new Response(null, { status: 204 });
    } catch {
      return new Response(null, { status: 503 });
    }
  }
  const { turn } = message.data;
  const isOutbound = message.data.direction === "outbound";
  const text = "text" in message.data ? message.data.text : "";

  try {
    const service = createSupabaseServiceClient();
    const employee = await getEmployee(service, config.data.organization, config.data.employee);
    if (employee?.status !== "active") return new Response(null, { status: 404 });
    const organizationName = await getOrganizationName(service, employee.organizationId);
    const direction = isOutbound ? "outbound" : "inbound";
    const teluguOpening = isOutbound ? "మీరు తిరిగి కాల్ చేయమన్నారు. ఇప్పుడు మాట్లాడవచ్చా?" : "మీకు ఎలా సహాయం చేయగలను?";
    const greeting = "language" in message.data && message.data.language === "te"
      ? `నమస్కారం. నేను ${organizationName} తరఫున మాట్లాడుతున్న ఏఐ సహాయకురాలిని. నా పేరు ${employee.name}. ${teluguOpening}`
      : callRehearsalOpening(direction, employee.name, organizationName, isOutbound);
    const claim = await service.rpc("begin_phone_turn", {
      p_organization: employee.organizationId, p_employee: employee.id, p_leg: legId, p_turn: turn,
      p_digest: createHash("sha256").update(text).digest("hex"),
      p_greeting: greeting,
      p_direction: direction,
    });
    if (claim.error) return new Response(null, { status: 503 });
    const state = result.parse(claim.data);
    if (state.kind === "unavailable") return new Response(null, { status: 404 });
    if (state.kind === "conflict") return new Response(null, { status: 409 });
    const response = (reply: string, endCall?: boolean) => Response.json({ turn, text: reply, ...(endCall && { endCall }) }, { headers: { "Cache-Control": "no-store" } });
    if (state.kind === "reply") return response(state.text, state.endCall);

    const conversation = await getConversationById(service, state.conversationId, employee.organizationId);
    if (!conversation || conversation.channel !== "phone" || conversation.employeeId !== employee.id) {
      return new Response(null, { status: 503 });
    }
    const reply = await runBrain({
      service, employee, organizationName, userText: text, channel: "phone", callDirection: direction,
      actor: { type: "customer", id: state.conversationId },
      conversation,
    }).catch(() => {
      const ending = callerWantsToEnd(text, isOutbound);
      return {
        text: ending ? "Goodbye." : "I could not verify that response. Please check with the team before repeating a request.",
        endCall: ending,
      };
    });
    const finished = await service.rpc("finish_phone_turn", {
      p_conversation: state.conversationId, p_turn: turn, p_reply: reply.text,
      p_end: Boolean(reply.endCall),
    });
    if (finished.error) return new Response(null, { status: 503 });
    if (!finished.data) return new Response(null, { status: 409 });
    return response(reply.text, reply.endCall);
  } catch {
    return new Response(null, { status: 503 });
  }
}
