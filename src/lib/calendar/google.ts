import "server-only";

import { createHash, createPrivateKey, sign } from "node:crypto";
import { z } from "zod";
import { AppError } from "@/lib/errors";

const timezone = z.string().refine((value) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
});
const binding = z.object({
  organization: z.uuid(),
  calendarId: z.string().trim().min(1).max(320).refine((id) => id !== "primary"),
  timezone,
});
const credentials = z.object({ client_email: z.email(), private_key: z.string().min(1).max(8192) });

export function googleCalendarSettings(organization: string) {
  if (process.env.GOOGLE_CALENDAR_ENABLED !== "true") return;
  const parsed = binding.safeParse({
    organization: process.env.GOOGLE_CALENDAR_ORGANIZATION_ID,
    calendarId: process.env.GOOGLE_CALENDAR_ID,
    timezone: process.env.GOOGLE_CALENDAR_TIME_ZONE ?? "Asia/Kolkata",
  });
  if (!parsed.success || parsed.data.organization !== organization) return;
  try {
    const key = credentials.parse(JSON.parse(process.env.GOOGLE_CALENDAR_SERVICE_ACCOUNT_JSON ?? ""));
    const privateKey = createPrivateKey(key.private_key);
    if (privateKey.asymmetricKeyType !== "rsa") return;
    return { ...parsed.data, email: key.client_email, privateKey };
  } catch {
    return;
  }
}

type Settings = NonNullable<ReturnType<typeof googleCalendarSettings>>;

export function calendarKey(config: Settings) {
  return createHash("sha256").update(config.calendarId.toLowerCase()).digest("hex");
}

export function calendarBinding(organization: string) {
  const config = googleCalendarSettings(organization);
  return config ? createHash("sha256")
    .update([calendarKey(config), config.email, config.timezone].join("\n")).digest("hex") : undefined;
}

const authUrl = "https://oauth2.googleapis.com/token";
const tokenShape = z.object({ access_token: z.string().min(1) });
const stamp = z.iso.datetime({ offset: true });
export type CalendarSlot = { start: string; end: string };
const busyShape = z.object({
  calendars: z.record(z.string(), z.object({
    busy: z.array(z.object({ start: stamp, end: stamp })),
    errors: z.array(z.unknown()).optional(),
  })),
});
const eventShape = z.object({
  id: z.string(), status: z.literal("confirmed"),
  start: z.object({ dateTime: stamp }), end: z.object({ dateTime: stamp }),
});

function calendarUnavailable() {
  return new AppError("provider_unavailable", "Calendar provider request failed", {
    publicMessage: "I couldn’t verify the calendar just now.",
  });
}

const timeout = () => AbortSignal.timeout(4000);

export async function googleCalendar(config: Settings) {
  const header = Buffer.from(JSON.stringify({ typ: "JWT", alg: "RS256" })).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const claims = Buffer.from(JSON.stringify({
    iss: config.email, aud: authUrl, iat: now, exp: now + 600,
    scope: "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.events.freebusy",
  })).toString("base64url");
  const unsigned = header + "." + claims;
  const assertion = unsigned + "." + sign("RSA-SHA256", Buffer.from(unsigned), config.privateKey).toString("base64url");
  let token: string;
  try {
    const response = await fetch(authUrl, {
      method: "POST", redirect: "error", signal: timeout(),
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    });
    if (!response.ok) throw calendarUnavailable();
    token = tokenShape.parse(await response.json()).access_token;
  } catch {
    throw calendarUnavailable();
  }
  const events = "/calendars/" + encodeURIComponent(config.calendarId) + "/events";
  const call = (path: string, body?: Record<string, unknown>) => fetch("https://www.googleapis.com/calendar/v3" + path, {
    method: body ? "POST" : "GET", redirect: "error", signal: timeout(), cache: "no-store",
    headers: { authorization: "Bearer " + token, ...(body && { "content-type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  async function matches(response: Response, id: string, slot: CalendarSlot) {
    if (!response.ok) return false;
    const parsed = eventShape.safeParse(await response.json());
    return parsed.success && parsed.data.id === id
      && Date.parse(parsed.data.start.dateTime) === Date.parse(slot.start)
      && Date.parse(parsed.data.end.dateTime) === Date.parse(slot.end);
  }
  return {
    async available(slot: CalendarSlot) {
      try {
        const response = await call("/freeBusy", {
          timeMin: slot.start, timeMax: slot.end, items: [{ id: config.calendarId }],
        });
        if (!response.ok) throw calendarUnavailable();
        const result = busyShape.parse(await response.json()).calendars[config.calendarId];
        if (!result || result.errors?.length) throw calendarUnavailable();
        return result.busy.length === 0;
      } catch {
        throw calendarUnavailable();
      }
    },
    async insert(id: string, slot: CalendarSlot): Promise<"booked" | "rejected" | "uncertain"> {
      try {
        const response = await call(events + "?sendUpdates=none", {
          id, summary: "AI Employee OS appointment",
          start: { dateTime: slot.start }, end: { dateTime: slot.end },
          visibility: "private", transparency: "opaque",
        });
        if (await matches(response, id, slot)) return "booked";
        if (response.status >= 400 && response.status < 500 && ![408, 409, 429].includes(response.status)) {
          return "rejected";
        }
      } catch {
        // Reconcile a lost response without issuing a second insert.
      }
      try {
        if (await matches(await call(events + "/" + id), id, slot)) return "booked";
      } catch {
        // Google can take time to expose a newly inserted event.
      }
      return "uncertain";
    },
  };
}
