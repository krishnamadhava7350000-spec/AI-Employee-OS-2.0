import { createHash } from "node:crypto";
import { z } from "zod";
import { readJson } from "@/lib/api/respond";
import { indianMobile } from "@/lib/phone/outbound";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
const event = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const name = z.string().trim().min(2).max(80);
const phone = z.string().max(32);
const course = z.string().trim().min(1).max(100).optional();
const payload = z.union([
  z.strictObject({ source: z.literal("form"), eventId: event, name, phone, course }),
  z
    .strictObject({
      source: z.literal("crm"),
      eventId: event,
      contact: z.strictObject({ fullName: name, mobile: phone, interest: course }),
    })
    .transform(({ source, eventId, contact }) => ({
      source,
      eventId,
      name: contact.fullName,
      phone: contact.mobile,
      course: contact.interest,
    })),
]);
const states = z.object({
  kind: z.enum([
    "denied",
    "rate",
    "daily",
    "status",
    "missing",
    "invalid",
    "suppressed",
    "accepted",
    "duplicate",
    "conflict",
  ]),
  reference: z.uuid().optional(),
  status: z.enum(["pending", "reviewed", "cancelled"]).optional(),
});
const codes = {
  denied: 401,
  rate: 429,
  daily: 429,
  status: 200,
  missing: 404,
  invalid: 400,
  suppressed: 409,
  accepted: 201,
  duplicate: 200,
  conflict: 409,
};
const reply = (status: number, value: unknown) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

async function handle(request: Request, context: { params: Promise<{ id: string }> }) {
  const secret = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const { id } = await context.params;
  if (!secret || !z.uuid().safeParse(id).success) return reply(401, { kind: "denied" });
  let values = null,
    reference = null;
  if (request.method === "GET") {
    reference = new URL(request.url).searchParams.get("reference");
    if (!z.uuid().safeParse(reference).success) return reply(400, { kind: "invalid" });
  } else {
    const body = await readJson(request);
    if (!body.ok) return body.response;
    const input = payload.safeParse(body.value);
    if (!input.success) return reply(400, { kind: "invalid" });
    const number = indianMobile(input.data.phone);
    if (!number) return reply(400, { kind: "invalid" });
    values = {
      source: input.data.source,
      event_id: input.data.eventId,
      phone: number,
      name: input.data.name,
      course: input.data.course,
    };
  }
  try {
    const { data, error } = await createSupabaseServiceClient().rpc("intake_request", {
      p_employee: id,
      p_hash: createHash("sha256").update(secret).digest("hex"),
      p_event: values,
      p_reference: reference,
    });
    const result = states.safeParse(data);
    if (!error && result.success) return reply(codes[result.data.kind], result.data);
  } catch {
    // Never log inbound contact data or credentials.
  }
  return reply(503, { kind: "unavailable" });
}
export { handle as GET, handle as POST };
