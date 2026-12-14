import { it, expect } from "vitest";
import { createTrial, apply, recall, balance, active, type Trial } from "@/lib/operations/trial";
const monday = Date.parse("2027-01-04T05:00:00Z");
function funded() {
  const s = createTrial("tenant", monday);
  apply(s, { op: "checkout", ref: "checkout1", amount: 5000 });
  apply(s, { op: "kyc", decision: "submit" });
  apply(s, { op: "kyc", decision: "verify" });
  apply(s, { op: "renew", channels: 2 });
  return s;
}
function enroll(s: Trial, n = 3) {
  apply(s, {
    op: "import",
    contacts: Array.from({ length: n }, (_, i) => ({ alias: "demo-" + (i + 1), permission: true })),
  });
  apply(s, { op: "tick", seconds: 10 });
}
it("blocks unverified activation, isolates exact-once checkout and monthly changes, and fails closed on renewal", () => {
  const s = createTrial("tenant", monday);
  const credit = { op: "checkout", ref: "topup1", amount: 1500 } as const;
  apply(s, credit);
  apply(s, credit);
  expect(balance(s)).toBe(1500);
  expect(() => apply(s, { ...credit, amount: 2000 })).toThrow();
  expect(() => apply(s, { op: "renew", channels: 2 })).toThrow();
  apply(s, { op: "kyc", decision: "submit" });
  apply(s, { op: "kyc", decision: "reject" });
  expect(() => apply(s, { op: "renew", channels: 2 })).toThrow();
  apply(s, { op: "kyc", decision: "submit" });
  apply(s, { op: "kyc", decision: "verify" });
  apply(s, { op: "renew", channels: 2 });
  apply(s, { op: "renew", channels: 2 });
  expect(balance(s)).toBe(202);
  apply(s, { op: "tick", seconds: 32 * 86400 });
  expect(() => apply(s, { op: "renew", channels: 2 })).toThrow();
  expect(balance(s)).toBe(202);
});
it("locks voice and tariff per call, bounds channels and releases reservations exactly once", () => {
  const s = funded();
  enroll(s);
  apply(s, { op: "start" });
  apply(s, { op: "settings", voice: "warm", tier: "plus", message: "Clinic hours changed." });
  apply(s, { op: "start" });
  expect(active(s).map((c) => c.tier)).toEqual(["standard", "plus"]);
  expect(active(s)[1]!.voice).toBe("warm");
  expect(() => apply(s, { op: "start" })).toThrow();
  const charge = { op: "finish", id: 1, result: "answered", seconds: 61 } as const;
  apply(s, charge);
  const after = balance(s);
  apply(s, charge);
  expect(balance(s)).toBe(after);
  apply(s, { ...charge, id: 2, result: "no answer" });
  expect(balance(s)).toBe(after);
  expect(s.calls[0]!.cost).toBe(2);
  expect(active(s)).toHaveLength(0);
});

it("imports 5,000 at a time to 50,000 with atomic validation, consent exclusions, pause and resume", () => {
  const s = funded();
  const batch = (base: number) =>
    Array.from({ length: 5000 }, (_, i) => ({ alias: "demo-" + (base + i + 1), permission: i !== 0 }));
  const first = batch(0);
  expect(() =>
    apply(s, { op: "import", contacts: [...first, { alias: "demo-9999", permission: true }] }),
  ).toThrow();
  expect(() =>
    apply(s, { op: "import", contacts: [...first.slice(0, 1), { alias: "real-name", permission: true }] }),
  ).toThrow();
  expect(Object.keys(s.contacts)).toHaveLength(0);
  for (let i = 0; i < 10; i++) apply(s, { op: "import", contacts: batch(i * 5000) });
  expect(Object.keys(s.contacts)).toHaveLength(50000);
  expect(() => apply(s, { op: "import", contacts: [{ alias: "demo-50001", permission: true }] })).toThrow();
  apply(s, { op: "pause", value: true });
  apply(s, { op: "tick", seconds: 10 });
  expect(() => apply(s, { op: "start" })).toThrow(/paused/);
  apply(s, { op: "pause", value: false });
  apply(s, { op: "start" });
  expect(s.calls[0]!.alias).toBe("demo-2");
});
it("remembers only consented caller fields for one tenant and employee, handles updates, callbacks and erasure", () => {
  const s = funded();
  enroll(s);
  const fact = {
    op: "remember",
    alias: "demo-1",
    employee: "sales",
    field: "course",
    value: "Design",
    consent: true,
  } as const;
  apply(s, fact);
  apply(s, { ...fact, value: "Math" });
  apply(s, { ...fact, field: "city", value: "Pune" });
  apply(s, { op: "callback", employee: "sales", alias: "demo-1", after: 600 });
  const view = (role = "sales", t = "tenant") => recall(s, t, role, "demo-1", "inbound")!;
  expect(view().facts).toEqual({ course: "Math", city: "Pune" });
  expect(view().callback).toBe(s.now + 600000);
  expect(recall(s, "tenant", "sales", "demo-1", "outbound")?.facts).toEqual(view().facts);
  expect(view("support").facts).toEqual({});
  expect(() => view("sales", "other")).toThrow();
  apply(s, { op: "forget", employee: "sales", alias: "demo-1", field: "course" });
  expect(view().facts).toEqual({ city: "Pune" });
  apply(s, { op: "forget", employee: "sales", alias: "demo-1", field: "all" });
  expect(view().facts).toEqual({});
  apply(s, fact);
  apply(s, { op: "tick", seconds: 31 * 86400 });
  expect(view().facts).toEqual({});
  apply(s, { op: "optout", alias: "demo-1" });
  expect(view()).toBeNull();
  expect(s.callbacks).toEqual([]);
  expect(() => apply(s, fact)).toThrow();
});
it("rechecks account opt-out and available budget at dispatch, pauses after rejection without charging twice", () => {
  const s = funded();
  enroll(s);
  apply(s, { op: "optout", alias: "demo-1" });
  apply(s, { op: "start" });
  expect(s.calls[0]!.alias).toBe("demo-2");
  expect(s.log.join(" ")).toContain("cancelled after opt-out");
  const before = balance(s);
  apply(s, { op: "finish", id: 1, result: "carrier rejected", seconds: 0 });
  expect(balance(s)).toBe(before);
  expect(() => apply(s, { op: "start" })).toThrow(/paused/);
  apply(s, { op: "pause", value: false });
  s.ledger[0]!.amount = 1299;
  expect(() => apply(s, { op: "start" })).toThrow(/Reserve/);
  expect(balance(s)).toBe(1);
});
it.each([
  ["ladder", 1200],
  ["hourly", 3600],
  ["daily", 86400],
] as const)("dispatches %s retries once, including after worker restart", (strategy, delay) => {
  const s = funded();
  s.policy.strategy = strategy;
  s.policy.attempts = 2;
  enroll(s, 1);
  apply(s, { op: "start" });
  apply(s, { op: "finish", id: 1, result: "no answer", seconds: 0 });
  const copy: Trial = JSON.parse(JSON.stringify(s));
  apply(copy, { op: "tick", seconds: delay - 1 });
  expect(() => apply(copy, { op: "start" })).toThrow();
  apply(copy, { op: "tick", seconds: 1 });
  apply(copy, { op: "start" });
  apply(copy, { op: "finish", id: 2, result: "no answer", seconds: 0 });
  expect(copy.contacts["demo-1"]!.sequence.next).toBeNull();
  expect(copy.calls).toHaveLength(2);
});
it("defers queued leads after a holiday or hours change, and terminates voicemail and long sessions separately", () => {
  const s = funded();
  enroll(s);
  apply(s, { op: "schedule", policy: { ...s.policy, holidays: ["2027-01-04"], openingHour: 11 } });
  apply(s, { op: "start" });
  expect(s.calls).toHaveLength(0);
  apply(s, { op: "tick", seconds: 86400 });
  apply(s, { op: "start" });
  expect(s.calls).toHaveLength(0);
  apply(s, { op: "tick", seconds: 1800 });
  apply(s, { op: "start" });
  apply(s, { op: "start" });
  apply(s, { op: "finish", id: 1, result: "voicemail", seconds: 5 });
  apply(s, { op: "tick", seconds: 300 });
  expect(s.calls.map((x) => x.result)).toEqual(["voicemail", "duration limit"]);
  expect(s.calls[1]!.cost).toBe(5);
});

it("renews a changed plan without modifying earlier call billing and refuses checkout credentials", () => {
  const s = funded();
  enroll(s);
  const sensitive = {
    op: "checkout",
    amount: 2000,
    ref: "bad",
    password: "fictional",
    card: "example",
  } as const;
  expect(() => apply(s, sensitive)).toThrow();
  expect(JSON.stringify(s)).not.toMatch(/fictional|example/);
  apply(s, { op: "start" });
  apply(s, { op: "finish", id: 1, result: "answered", seconds: 30 });
  const before = structuredClone(s.ledger);
  apply(s, { op: "settings", voice: "bright", tier: "plus", message: "Updated test message" });
  apply(s, { op: "start" });
  apply(s, { op: "finish", id: 2, result: "answered", seconds: 30 });
  expect(s.ledger.slice(0, before.length)).toEqual(before);
  expect(s.calls.map((c) => c.cost)).toEqual([1, 2]);
  apply(s, { op: "renew", channels: 3 });
  expect(s.ledger.at(-1)?.amount).toBe(-649);
  apply(s, { op: "tick", seconds: 32 * 86400 });
  apply(s, { op: "renew", channels: 1 });
  expect(s.channels).toBe(1);
  expect(s.ledger.at(-1)?.amount).toBe(-649);
});
