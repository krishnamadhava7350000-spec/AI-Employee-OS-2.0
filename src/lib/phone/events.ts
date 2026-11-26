import { z } from "zod";

export const legIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);

export const eventEnvelope = z.object({
  event_sid: z.string().min(1).max(128),
  event_name: z.string(),
  event_timestamp: z.iso.datetime({ offset: true }),
  data: z.object({
    account_sid: z.string(),
    exophone: z.string(),
    leg_sid: legIdSchema,
    contact_uri: z.string().max(128).optional(),
    direction: z.string().optional(),
    terminal_status: z.string().nullish(),
  }),
});

export function statusFor(name: string, terminal?: string | null) {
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
