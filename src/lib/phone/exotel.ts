import "server-only";

import { z } from "zod";

export const exotelCallSid = z.string().regex(/^[a-f0-9]{32}$/i);
const configSchema = z.object({
  organizationId: z.uuid(),
  employeeId: z.uuid(),
  account: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  key: z.string().min(1),
  token: z.string().min(1),
  phoneSid: z.string().min(1),
});

export function exotelConfig() {
  const result = configSchema.safeParse({
    organizationId: process.env.EXOTEL_ORGANIZATION_ID,
    employeeId: process.env.EXOTEL_EMPLOYEE_ID,
    account: process.env.EXOTEL_ACCOUNT_SID,
    key: process.env.EXOTEL_API_KEY,
    token: process.env.EXOTEL_API_TOKEN,
    phoneSid: process.env.EXOTEL_PHONE_NUMBER_SID,
  });
  return result.success ? result.data : undefined;
}

const statuses = {
  ringing: "ringing",
  "in-progress": "answered",
  completed: "completed",
  busy: "busy",
  failed: "failed",
  "no-answer": "no_answer",
} as const;

const responseSchema = z.object({
  Call: z.object({
    Sid: exotelCallSid,
    AccountSid: z.string(),
    PhoneNumberSid: z.string(),
    Status: z.enum(Object.keys(statuses) as [keyof typeof statuses, ...Array<keyof typeof statuses>]),
    Direction: z.enum(["inbound", "outbound-api", "outbound-dial"]),
    DateUpdated: z.string(),
    Duration: z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)])
      .pipe(z.number().int().nonnegative().max(2147483647)).nullish(),
  }),
});

export async function readExotelCall(config: z.infer<typeof configSchema>, sid: string) {
  if (!exotelCallSid.safeParse(sid).success) throw new Error("Invalid call ID.");
  const response = await fetch(
    `https://api.in.exotel.com/v1/Accounts/${encodeURIComponent(config.account)}/Calls/${sid}.json`,
    {
      headers: { authorization: `Basic ${Buffer.from(`${config.key}:${config.token}`).toString("base64")}` },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    },
  );
  if (!response.ok) throw new Error(`Call lookup failed (HTTP ${response.status}).`);
  const { Call: call } = responseSchema.parse(await response.json());
  if (call.AccountSid !== config.account || call.PhoneNumberSid !== config.phoneSid ||
      call.Sid.toLowerCase() !== sid.toLowerCase()) throw new Error("Call does not match configured line.");
  // This adapter supports Mumbai accounts with local call-detail timestamps in IST.
  const localDate = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(call.DateUpdated);
  const date = localDate ? call.DateUpdated.replace(" ", "T") + "+05:30" : call.DateUpdated;
  if (!z.iso.datetime({ offset: true }).safeParse(date).success) throw new Error("Invalid call timestamp.");
  return {
    p_employee_id: config.employeeId,
    p_organization_id: config.organizationId,
    p_carrier: "exotel",
    p_carrier_call_id: call.Sid.toLowerCase(),
    p_direction: call.Direction === "inbound" ? "inbound" : "outbound",
    p_status: statuses[call.Status],
    p_occurred_at: new Date(date).toISOString(),
    p_duration_seconds: call.Duration ?? null,
  };
}
