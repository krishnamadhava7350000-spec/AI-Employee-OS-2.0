import "server-only";

import { z } from "zod";
import { AppError, ToolOutcomeUnknownError } from "@/lib/errors";
import type { ToolContext, ToolDefinition } from "@/lib/brain/tools";
import { calendarBinding, calendarKey, googleCalendar, googleCalendarSettings, type CalendarSlot } from "./google";

const instant = z.iso.datetime({ offset: true }).transform((value) => new Date(value).toISOString());
const schema = z.strictObject({ start: instant, end: instant }).refine(({ start, end }) => {
  const duration = Date.parse(end) - Date.parse(start);
  return duration >= 15 * 60_000 && duration <= 8 * 60 * 60_000;
});
const parameters = {
  type: "object",
  properties: {
    start: { type: "string", description: "Exact date and time in RFC 3339 with a UTC offset" },
    end: { type: "string", description: "Exact end time in RFC 3339 with a UTC offset. Duration 15 minutes to 8 hours." },
  },
  required: ["start", "end"],
  additionalProperties: false,
};

function describe(slot: CalendarSlot, timezone: string) {
  const date = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium", timeStyle: "short", timeZone: timezone,
  });
  return `${date.format(new Date(slot.start))} to ${date.format(new Date(slot.end))} (${timezone})`;
}

function requireFutureSlot(args: Record<string, unknown>) {
  const slot = schema.parse(args);
  if (Date.parse(slot.start) <= Date.now()) {
    throw new AppError("validation", "Booking start is in the past", {
      publicMessage: "That time has passed. Please choose a future time.",
    });
  }
  return slot;
}

function setup(context: ToolContext, args: Record<string, unknown>) {
  const config = googleCalendarSettings(context.organizationId);
  if (!config) throw new AppError("configuration", "Calendar is unavailable for this workspace");
  const slot = requireFutureSlot(args);
  return {
    config, slot, label: describe(slot, config.timezone),
    range: { p_calendar: calendarKey(config), p_start: slot.start, p_end: slot.end },
  };
}

export const checkCalendarSlot: ToolDefinition = {
  name: "check_calendar_slot",
  label: "Check calendar availability",
  description: "Check whether an exact future appointment interval is free. Ask for missing date, time or duration first. This check does not book anything.",
  parameters, schema, requiresConfirmation: false, public: true, binding: calendarBinding,
  summarize: () => "Check this calendar slot.",
  execute: async (context, args) => {
    const { config, slot, label, range } = setup(context, args);
    const hold = await context.service.rpc("calendar_slot_clear", range);
    if (hold.error || typeof hold.data !== "boolean") throw new Error("Could not read calendar holds.");
    const free = hold.data && await (await googleCalendar(config)).available(slot);
    return {
      verified: true,
      summary: free ? `The calendar shows ${label} is available at the moment.`
        : `The slot from ${label} is unavailable. Please choose another time.`,
    };
  },
};

export const bookCalendarSlot: ToolDefinition = {
  name: "book_calendar_slot",
  label: "Book a calendar appointment",
  description: "Propose a booking for an exact future interval only when the customer explicitly requests a booking. Ask for missing date, time or duration. The customer must confirm the displayed interval before this tool writes to the calendar.",
  parameters, schema, requiresConfirmation: true, public: true, binding: calendarBinding,
  summarize: (args, organization) => `Book the calendar slot from ${describe(schema.parse(args), googleCalendarSettings(organization)?.timezone ?? "UTC")}.`,
  execute: async (context, args) => {
    const { config, slot, label, range } = setup(context, args);
    const calendar = await googleCalendar(config);
    const booking = { p_key: context.idempotencyKey, p_org: context.organizationId };
    const reserved = await context.service.rpc("reserve_calendar_booking", {
      ...booking, ...range, p_employee: context.employeeId, p_conversation: context.conversationId,
    });
    if (reserved.error) throw new Error("Could not reserve calendar slot.");
    const taken = () => new AppError("conflict", "Calendar slot is unavailable", {
      publicMessage: "That slot is no longer available. Please choose another time.",
    });
    if (reserved.data !== true) throw taken();

    async function finish(state: "booked" | "rejected" | "uncertain") {
      const result = await context.service.rpc("finish_calendar_booking", { ...booking, p_state: state });
      if (result.error || result.data !== true) throw new Error("Could not persist calendar outcome.");
    }

    try {
      if (!await calendar.available(slot)) throw taken();
    } catch (error) {
      await finish("rejected");
      throw error;
    }

    const event = "aeo" + context.idempotencyKey.replaceAll("-", "");
    const outcome = await calendar.insert(event, slot);
    try {
      await finish(outcome);
    } catch {
      if (outcome === "rejected") throw new Error("Could not record rejected booking.");
      throw new ToolOutcomeUnknownError("Could not persist calendar outcome");
    }
    if (outcome === "uncertain") throw new ToolOutcomeUnknownError("Calendar event not verified");
    if (outcome === "rejected") throw new Error("Calendar rejected booking.");
    return { verified: true, summary: `Your appointment is booked from ${label}.`, reference: event.slice(-8) };
  },
};
