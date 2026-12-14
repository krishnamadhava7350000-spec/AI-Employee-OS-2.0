import { z } from "zod";

export const teams = ["sales", "support", "staff"] as const;
type Team = (typeof teams)[number];
const context = z.object({
  caseId: z.string().regex(/^case-[0-9]{1,6}$/),
  topic: z.enum(["availability", "refund", "order", "complaint"]),
});
export type Route = { tenant: string; path: Team[]; context: z.output<typeof context>; reason: string };
export function openRoute(tenant: string, source: Team, details: unknown): Route {
  return { tenant, path: [source], context: context.parse(details), reason: "Initial enquiry" };
}
export function delegate(r: Route, tenant: string, target: Team): Route {
  if (
    !tenant ||
    r.tenant !== tenant ||
    r.path.includes(target) ||
    r.path.length >= 3 ||
    r.path.at(-1) === "staff"
  )
    throw Error("Delegation denied");
  if (r.context.topic === "refund" && target !== "staff") throw Error("Staff approval required");
  return {
    tenant,
    path: [...r.path, target],
    context: context.parse(r.context),
    reason: r.context.topic === "refund" ? "Refund requires human approval" : "Specialist requested",
  };
}
export type BookingDesk = {
  supportAccess: boolean;
  slots: Record<string, Team>;
};
export function performSkill(team: Team, skill: "booking" | "refund", desk: BookingDesk, slot: string) {
  if (skill === "refund" || (team !== "sales" && !(team === "support" && desk.supportAccess))) {
    return { status: "denied", reason: "Role lacks authority" };
  }
  if (!["10:00", "11:00", "12:00"].includes(slot)) throw Error("Invalid trial slot");
  if (Object.hasOwn(desk.slots, slot)) return { status: "occupied", slot };
  desk.slots[slot] = team;
  return { status: "reserved", slot };
}
export function escalate(r: Route, request: string, terms: string[]) {
  const match = ["refund", ...terms].find(
    (word) => word.trim() && request.toLowerCase().includes(word.trim().toLowerCase()),
  );
  if (!match) return r;
  return {
    ...delegate(r, r.tenant, "staff"),
    reason: match === "refund" ? "Refund requires human approval" : "Matched escalation rule",
  };
}

export type Switchboard = {
  connect(mode: "blind" | "warm", signal: AbortSignal): Promise<"ready" | "busy">;
  handoff(context: Route["context"], signal: AbortSignal): Promise<boolean>;
};
export async function transfer(r: Route, mode: "blind" | "warm", board: Switchboard, timeout = 5000) {
  const destination = delegate(r, r.tenant, "staff");
  const control = new AbortController();
  const fallback = { status: "staff follow-up required", route: r };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const attempt = async () => {
      if ((await board.connect(mode, control.signal)) !== "ready" || control.signal.aborted) return fallback;
      if (!(await board.handoff(destination.context, control.signal)) || control.signal.aborted)
        return fallback;
      return { status: mode === "warm" ? "introduced to staff" : "transferred", route: destination };
    };
    return await Promise.race([
      attempt(),
      new Promise<typeof fallback>((resolve) => {
        timer = setTimeout(() => {
          control.abort();
          resolve(fallback);
        }, timeout);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

// The sandbox switchboard accepts two known menus. It has no carrier destination.
export async function navigateIVR(
  read: (digits: string, signal: AbortSignal) => Promise<string>,
  limitMs = 3000,
) {
  const digits: string[] = [];
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), limitMs);
  const end = new Promise<null>((resolve) =>
    stop.signal.addEventListener("abort", () => resolve(null), { once: true }),
  );
  try {
    for (let i = 0; i < 5; i++) {
      const menu = await Promise.race([read(digits.join(""), stop.signal), end]);
      if (menu === null) return { status: "timeout", digits };
      if (menu === "connected") return { status: "connected", digits };
      if (menu === "language") digits.push("1");
      else if (menu === "service") digits.push("2");
      else return { status: "unknown menu", digits };
    }
    return { status: "step limit", digits };
  } catch {
    return { status: "unavailable", digits };
  } finally {
    clearTimeout(timer);
  }
}

export function channels(cameraConsent: boolean, videoQuota: number) {
  return {
    video: cameraConsent && Number.isSafeInteger(videoQuota) && videoQuota > 0,
    voice: true,
    text: true,
  };
}

export type Thread = {
  tenant: string;
  identity: string;
  channels: ("voice" | "chat" | "messaging")[];
  turns: string[];
};
export function linkChannel(
  thread: Thread,
  permission: { tenant: string; identity: string; consent: boolean },
  channel: Thread["channels"][number],
) {
  if (!permission.consent || permission.tenant !== thread.tenant || permission.identity !== thread.identity)
    throw Error("Link denied");
  return { ...thread, channels: [...new Set([...thread.channels, channel])] };
}
