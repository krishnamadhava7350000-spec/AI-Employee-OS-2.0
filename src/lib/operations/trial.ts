import { z } from "zod";
import {
  advance,
  examplePolicy,
  ist,
  policySchema,
  queue,
  type Policy,
  type Queue,
} from "@/lib/simulation/schedule";
import { voiceOptions } from "@/lib/employee-brief";

const day = 86400000;
const alias = z.string().regex(/^demo-[1-9][0-9]{0,5}$/);
const contact = z.strictObject({ alias, permission: z.boolean() });
const integer = z.number().int().positive();
const voice = z.enum(voiceOptions);
const tier = z.enum(["standard", "plus"]);
const fishVoiceId = z.string().regex(/^[a-f0-9]{32}$/);
const settings = z.strictObject({ voice, tier, message: z.string().trim().min(3).max(240), voiceId: fishVoiceId.optional() });
const command = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("checkout"),
    ref: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    amount: integer.max(100000),
  }),
  z.strictObject({ op: z.literal("kyc"), decision: z.enum(["submit", "reject", "verify"]) }),
  z.strictObject({ op: z.literal("renew"), channels: integer.max(10) }),
  z.strictObject({ op: z.literal("settings"), ...settings.shape }),
  z.strictObject({ op: z.literal("schedule"), policy: policySchema }),
  z.strictObject({ op: z.literal("tick"), seconds: integer.max(366 * 86400) }),
  z.strictObject({ op: z.literal("import"), contacts: z.array(contact).min(1).max(5000) }),
  z.strictObject({ op: z.literal("pause"), value: z.boolean() }),
  z.strictObject({ op: z.literal("optout"), alias }),
  z.strictObject({ op: z.literal("start") }),
  z.strictObject({
    op: z.literal("finish"),
    id: integer,
    seconds: z.number().int().min(0).max(86400),
    result: z.enum(["answered", "no answer", "carrier rejected", "unknown", "voicemail"]),
  }),
  z.strictObject({
    op: z.literal("remember"),
    alias,
    employee: z.enum(["sales", "support"]),
    field: z.enum(["course", "city"]),
    value: z.string().trim().min(1).max(50),
    consent: z.literal(true),
  }),
  z.strictObject({
    op: z.literal("forget"),
    alias,
    employee: z.enum(["sales", "support"]),
    field: z.enum(["course", "city", "all"]),
  }),
  z.strictObject({
    op: z.literal("callback"),
    alias,
    employee: z.enum(["sales", "support"]),
    after: integer.max(604800),
  }),
]);
export type Command = z.input<typeof command>;
type Recipient = { permission: boolean; sequence: Queue; status: string; consentAt: number | null };
type Call = z.output<typeof settings> & {
  employee: string;
  id: number;
  alias: string;
  start: number;
  rate: number;
  cost: number;
  result: string;
  seconds: number;
};
type Memory = { value: string; until: number; consentAt: number };
export type Trial = {
  schema: 1;
  profile: string;
  tenant: string;
  now: number;
  kyc: "new" | "pending" | "verified" | "rejected";
  channels: number;
  month: string;
  ledger: { ref: string; amount: number; at: number }[];
  settings: z.output<typeof settings>;
  paused: boolean;
  policy: Policy;
  contacts: Record<string, Recipient>;
  calls: Call[];
  memories: Record<string, Record<string, Memory>>;
  callbacks: { key: string; due: number }[];
  log: string[];
};
export function createTrial(tenant: string, now: number): Trial {
  return {
    schema: 1,
    profile: "sales",
    tenant,
    now,
    kyc: "new",
    channels: 0,
    month: "",
    ledger: [],
    settings: { voice: "calm", tier: "standard", message: "The clinic opens at nine tomorrow." },
    paused: false,
    policy: structuredClone(examplePolicy),
    contacts: {},
    calls: [],
    memories: {},
    callbacks: [],
    log: [],
  };
}
export class TrialError extends Error {}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new TrialError(message);
}
export const balance = (s: Trial) => s.ledger.reduce((sum, e) => sum + e.amount, 0);
export const active = (s: Trial) => s.calls.filter((c) => c.result === "active");
export const available = (s: Trial) => balance(s) - active(s).reduce((sum, c) => sum + 5 * c.rate, 0);
const month = (s: Trial) => ist(s.now).slice(0, 7);
export function trace(s: Trial, event: string) {
  s.log = [ist(s.now) + " · " + event, ...s.log].slice(0, 100);
}
function post(s: Trial, ref: string, amount: number) {
  const entry = s.ledger.find((e) => e.ref === ref);
  if (entry) {
    check(entry.amount === amount, "Conflicting ledger reference.");
    return false;
  }
  check(amount >= 0 || available(s) >= -amount, "Insufficient available trial credits.");
  s.ledger.push({ ref, amount, at: s.now });
  return true;
}
function finish(s: Trial, id: number, result: string, seconds: number) {
  const call = s.calls[id - 1];
  check(call, "Unknown attempt.");
  const final = result === "answered" && seconds >= 300 ? "duration limit" : result;
  const duration = Math.min(seconds, 300);
  if (call.result !== "active") {
    check(call.result === final && call.seconds === duration, "Attempt already settled.");
    return;
  }
  const lead = s.contacts[call.alias];
  check(lead, "Unknown recipient.");
  call.result = final;
  call.seconds = duration;
  call.cost = result === "answered" ? Math.ceil(duration / 60) * call.rate : 0;
  if (call.cost) post(s, "usage-" + id, -call.cost);
  const outcome =
    result === "no answer" || result === "unknown" || result === "carrier rejected" ? result : "answered";
  lead.sequence = advance(
    lead.sequence,
    { ...s.policy, holidays: [], weekdays: [0, 1, 2, 3, 4, 5, 6], openingHour: 0, closingHour: 24 },
    s.now,
    lead.permission,
    outcome,
  );
  // Reapply the actual calendar to the due time. Completion can occur after closing.
  if (lead.sequence.next !== null) lead.sequence.next = queue(lead.sequence.next - 10000, s.policy).next;
  lead.status = lead.sequence.next !== null ? "retry" : final;
  if (result === "carrier rejected" || result === "unknown") s.paused = true;
  trace(s, call.alias + " · " + final + " · " + call.cost + " credits");
}
export function recall(
  s: Trial,
  tenant: string,
  employee: string,
  identity: string,
  direction: "inbound" | "outbound",
) {
  check(s.tenant === tenant, "Workspace mismatch.");
  const who = alias.parse(identity);
  if (!s.contacts[who]?.permission) return null;
  const key = employee + "/" + who;
  const facts = Object.fromEntries(
    Object.entries(s.memories[key] ?? {})
      .filter(([, v]) => v.until > s.now)
      .map(([k, v]) => [k, v.value]),
  );
  return { direction, identity: who, facts, callback: s.callbacks.find((x) => x.key === key)?.due ?? null };
}
// All mutation happens in a private copy before the database compare-and-swap.
// This dispatcher has no carrier or payment transport.
export function apply(s: Trial, input: Command) {
  const c = command.parse(input);
  switch (c.op) {
    case "checkout":
      if (post(s, "checkout-" + c.ref, c.amount)) trace(s, "Mock checkout credited " + c.amount);
      break;
    case "kyc":
      if (c.decision === "submit") {
        check(["new", "rejected"].includes(s.kyc), "Application already submitted.");
        s.kyc = "pending";
      } else {
        check(s.kyc === "pending", "Submit the test application first.");
        s.kyc = c.decision === "verify" ? "verified" : "rejected";
      }
      trace(s, "Mock carrier verification · " + s.kyc);
      break;
    case "renew": {
      check(s.kyc === "verified", "Carrier verification required.");
      const current = month(s);
      const prior = s.month === current ? s.channels : 0;
      check(
        c.channels >= prior && c.channels >= active(s).length,
        "Reduce capacity at renewal after active calls finish.",
      );
      if (c.channels === prior) return;
      post(s, "plan-" + current + "-" + c.channels, -649 * (c.channels - prior));
      s.month = current;
      s.channels = c.channels;
      trace(s, "Number active · " + c.channels + " channels in " + current);
      break;
    }
    case "tick":
      s.now += c.seconds * 1000;
      for (const call of active(s)) if (s.now - call.start >= 300000) finish(s, call.id, "answered", 300);
      for (const fields of Object.values(s.memories))
        for (const [field, m] of Object.entries(fields)) if (m.until <= s.now) delete fields[field];
      break;
    case "settings":
      s.settings = {
        voice: c.voice,
        tier: c.tier,
        message: c.message,
        ...(c.voiceId ? { voiceId: c.voiceId } : {}),
      };
      trace(s, "Future calls · " + c.voice + " · " + c.tier);
      break;
    case "schedule":
      s.policy = c.policy;
      trace(s, "Updated schedule · " + c.policy.strategy);
      break;
    case "import": {
      const known = new Set(Object.keys(s.contacts));
      for (const item of c.contacts) {
        check(!known.has(item.alias), "Duplicate recipient. No contacts imported.");
        known.add(item.alias);
      }
      check(known.size <= 50000, "Campaign capacity is 50,000.");
      const first = queue(s.now, s.policy);
      for (const item of c.contacts)
        s.contacts[item.alias] = {
          permission: item.permission,
          consentAt: item.permission ? s.now : null,
          sequence: { next: item.permission ? first.next : null, events: [] },
          status: item.permission ? "queued" : "excluded",
        };
      trace(s, "Imported " + c.contacts.length + " synthetic contacts.");
      break;
    }
    case "pause":
      s.paused = c.value;
      trace(s, c.value ? "Campaign paused" : "Campaign resumed");
      break;
    case "optout": {
      const lead = s.contacts[c.alias];
      check(lead, "Unknown recipient.");
      lead.permission = false;
      lead.status = "cancelled";
      lead.sequence = advance(lead.sequence, s.policy, s.now, false, "unknown");
      for (const role of ["sales", "support"]) delete s.memories[role + "/" + c.alias];
      s.callbacks = s.callbacks.filter((v) => !v.key.endsWith("/" + c.alias));
      for (const call of active(s)) if (call.alias === c.alias) finish(s, call.id, "cancelled", 0);
      trace(s, c.alias + " · cancelled after opt-out");
      break;
    }
    case "start": {
      check(!s.paused, "Campaign paused.");
      check(s.kyc === "verified" && s.month === month(s), "Verify and activate a number for this month.");
      check(active(s).length < s.channels, "No channel available.");
      const rate = s.settings.tier === "standard" ? 1 : 2;
      check(available(s) >= 5 * rate, "Reserve five minutes of trial credits first.");
      const ready = Object.entries(s.contacts).find(
        ([, p]) =>
          p.permission &&
          p.consentAt !== null &&
          p.status !== "active" &&
          p.sequence.next !== null &&
          p.sequence.next <= s.now &&
          p.sequence.events.length < s.policy.attempts,
      );
      check(ready, "No eligible recipients are due.");
      const [who, person] = ready;
      const opening = queue(s.now - 10000, s.policy).next;
      if (opening !== s.now) {
        person.sequence.next = opening;
        trace(s, who + " · deferred until opening");
        return;
      }
      person.status = "active";
      s.calls.push({
        ...s.settings,
        employee: s.profile,
        id: s.calls.length + 1,
        alias: who,
        start: s.now,
        rate,
        cost: 0,
        result: "active",
        seconds: 0,
      });
      trace(s, who + " · started on " + s.settings.tier);
      break;
    }
    case "finish":
      finish(s, c.id, c.result, c.seconds);
      break;
    case "remember": {
      check(s.contacts[c.alias]?.permission, "Consent required.");
      const fields = (s.memories[c.employee + "/" + c.alias] ??= {});
      fields[c.field] = { value: c.value, until: s.now + 30 * day, consentAt: s.now };
      trace(s, c.employee + " · saved " + c.field);
      break;
    }
    case "forget": {
      const key = c.employee + "/" + c.alias;
      if (c.field === "all") delete s.memories[key];
      else if (s.memories[key]) delete s.memories[key][c.field];
      trace(s, c.employee + " · removed " + c.field);
      break;
    }
    case "callback": {
      check(s.contacts[c.alias]?.permission, "Consent required.");
      const key = c.employee + "/" + c.alias;
      s.callbacks = s.callbacks.filter((x) => x.key !== key);
      s.callbacks.push({ key, due: queue(s.now + c.after * 1000 - 10000, s.policy).next! });
      trace(s, c.employee + " · callback scheduled");
      break;
    }
  }
}
