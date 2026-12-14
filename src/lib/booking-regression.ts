import { z } from "zod";

const diagnoses = {
  unknown_result: "The booking outcome is uncertain. Check the provider before retrying.",
  action_failed: "The booking action failed. Review the action record before trying again.",
  not_executed: "The booking never reached execution. Check approval and expiry.",
  missing_verification: "The tool did not verify its result. Check the provider receipt.",
  missing_slot: "No calendar slot matches the action. Reconcile the booking before retrying.",
  slot_unconfirmed: "The matching slot is not booked. Check the calendar before retrying.",
};

// Only these literal enums and boolean values may enter the read-only SQL export.
const fixture = z.strictObject({
  status: z.enum([
    "proposed",
    "confirmed",
    "executing",
    "executed",
    "failed",
    "uncertain",
    "expired",
    "cancelled",
  ]),
  verified: z.boolean(),
  slot: z.enum(["held", "booked", "rejected", "uncertain"]).nullable(),
  expected: z.enum(Object.keys(diagnoses) as (keyof typeof diagnoses)[]),
});

export function bookingRegression(input: unknown) {
  const parsed = fixture.safeParse(input);
  if (!parsed.success) return null;
  const { status, verified, slot, expected } = parsed.data;
  const state = slot === null ? "null" : "'" + slot + "'";
  return {
    explanation: diagnoses[expected],
    sql: `select public.booking_check('${status}',${verified},${state}) = '${expected}' as reproduced;\n`,
  };
}
