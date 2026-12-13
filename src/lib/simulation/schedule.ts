import { z } from "zod";

const minute = 60_000;
const offset = 330 * minute;
export const policySchema = z.strictObject({
  openingHour: z.number().int().min(0).max(23),
  closingHour: z.number().int().min(1).max(24),
  holidays: z.array(z.iso.date()).max(366),
  weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  attempts: z.number().int().min(1).max(10),
  strategy: z.enum(["ladder", "hourly", "daily"]),
}).refine((p) => p.closingHour > p.openingHour, "Closing hour must follow opening");
export type Policy = z.infer<typeof policySchema>;
export const examplePolicy: Policy = {
  openingHour: 9, closingHour: 18, weekdays: [1, 2, 3, 4, 5], holidays: [],
  attempts: 3, strategy: "ladder",
};

export function ist(epoch: number) {
  return new Date(epoch + offset).toISOString().slice(0, 19).replace("T", " ");
}

function nextOpen(time: number, p: Policy) {
  for (let day = 0; day < 3700; day++) {
    const local = new Date(time + offset);
    const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - offset;
    const close = midnight + p.closingHour * 60 * minute;
    if (time < close && p.weekdays.includes(local.getUTCDay()) && !p.holidays.includes(ist(time).slice(0, 10))) {
      return Math.max(time, midnight + p.openingHour * 60 * minute);
    }
    time = midnight + 1440 * minute;
  }
  throw Error("No opening within the simulation period");
}

// An offline policy model. The only output is a new immutable event history.
// Time comes from the caller. This module cannot contact a carrier.
export type Queue = { next: number | null; events: { time: number; outcome: string }[] };
export function queue(arrival: number, settings: Policy): Queue {
  if (!Number.isFinite(arrival)) throw Error("Invalid arrival time");
  return { next: nextOpen(arrival + 10_000, policySchema.parse(settings)), events: [] };
}

export type Outcome = "no answer" | "answered" | "carrier rejected" | "unknown";
export function advance(state: Queue, settings: Policy, now: number, consent: boolean, outcome: Outcome): Queue {
  const p = policySchema.parse(settings);
  if (!Number.isFinite(now)) throw Error("Invalid clock");
  if (state.next === null) return state;
  const stop = (reason: string) => ({ next: null, events: [...state.events, { time: now, outcome: reason }] });
  if (!consent) return stop("Cancelled after opt-out");
  if (state.events.length >= p.attempts) return stop("Attempt limit reached");
  if (now < state.next) return state;
  const eligible = nextOpen(now, p);
  if (eligible > now) return { ...state, next: eligible };
  const events = [...state.events, { time: now, outcome }];
  if (outcome !== "no answer" || events.length >= p.attempts) return { next: null, events };
  const minutes = p.strategy === "daily" ? 1440 : p.strategy === "hourly" ? 60 : events.length === 1 ? 20 : 120;
  return { next: nextOpen(now + minutes * minute, p), events };
}
