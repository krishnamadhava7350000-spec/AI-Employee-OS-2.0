import { it, expect } from "vitest";
import {
  createRecording,
  issueNotice,
  withdrawRecording,
  download,
  exampleRecording,
  expireRecording,
  measure,
  extractArtifact,
  callNotes,
} from "@/lib/operations/audio";
const auth = { tenant: "team", actor: "one", owner: true },
  secret = "a".repeat(32);
it("requires disclosure and consent, authenticates encrypted audio and audits downloads until expiry", () => {
  const notice = issueNotice(auth, 0);
  expect(() => createRecording(auth, false, notice, 0, secret)).toThrow();
  expect(() => createRecording(auth, true, undefined, 0, secret)).toThrow();
  expect(() => createRecording(auth, true, { ...notice, tenant: "other" }, 0, secret)).toThrow();
  expect(() => createRecording(auth, true, { ...notice, actor: "different" }, 0, secret)).toThrow();
  expect(() => createRecording(auth, true, { ...notice, version: "retired" }, 0, secret)).toThrow();
  expect(() => createRecording(auth, true, notice, -1, secret)).toThrow();
  expect(() => createRecording(auth, true, notice, 600000, secret)).toThrow();
  const v = createRecording(auth, true, notice, 0, secret);
  expect(Buffer.from(v.sealed!, "base64").includes(Buffer.from("RIFF"))).toBe(false);
  expect(() => download(v, { ...auth, tenant: "other" }, 1, secret)).toThrow();
  expect(() => download(v, { ...auth, owner: false }, 1, secret)).toThrow();
  expect(() => download(v, auth, 1, "b".repeat(32))).toThrow();
  expect(download(v, auth, 90 * 86400000 - 1, secret)).toEqual(exampleRecording());
  expect(() => download(v, auth, 90 * 86400000, secret)).toThrow(/expired/);
  expireRecording(v, 91 * 86400000);
  expect(v.sealed).toBeNull();
  expect(v.audit.map((a) => a.event)).toEqual(["created", "downloaded", "expired"]);
});
it("measures stereo timing including overlap and excludes silence and caller content from metrics", () => {
  expect(measure(exampleRecording())).toEqual({
    callerMs: 1500,
    employeeMs: 1000,
    callerShare: 0.6,
    segments: [
      { speaker: "caller", startMs: 0, endMs: 1000 },
      { speaker: "employee", startMs: 1250, endMs: 2250 },
      { speaker: "caller", startMs: 2000, endMs: 2500 },
    ],
  });
});
it("extracts only caller-stated outcomes and preserves unknown or withdrawn values", () => {
  const sample = [
    { speaker: "employee" as const, text: "Would you like a refund?" },
    { speaker: "caller" as const, text: "Delivery. Call me back." },
  ];
  expect(extractArtifact(sample)).toEqual({ topic: "delivery", callback: true });
  expect(extractArtifact(sample.slice(0, 1))).toEqual({ topic: null, callback: null });
  expect(extractArtifact([...sample, { speaker: "caller", text: "Do not call me back" }]).callback).toBe(
    false,
  );
});

it("detects a sustained synthetic mailbox tone and stops only its active attempt", async () => {
  const { mailboxTone, syntheticMailbox } = await import("@/lib/operations/audio");
  const { createTrial, apply, active } = await import("@/lib/operations/trial");
  const s = createTrial("demo", Date.parse("2027-01-04T05:00:00Z"));
  apply(s, { op: "checkout", ref: "test", amount: 1000 });
  apply(s, { op: "kyc", decision: "submit" });
  apply(s, { op: "kyc", decision: "verify" });
  apply(s, { op: "renew", channels: 1 });
  apply(s, { op: "import", contacts: [{ alias: "demo-1", permission: true }] });
  apply(s, { op: "tick", seconds: 10 });
  apply(s, { op: "start" });
  expect(mailboxTone(new Int16Array(8000))).toBe(false);
  expect(mailboxTone(syntheticMailbox().slice(-800))).toBe(false);
  if (mailboxTone(syntheticMailbox())) apply(s, { op: "finish", id: 1, result: "voicemail", seconds: 1 });
  expect(active(s)).toHaveLength(0);
  expect(s.calls[0]).toMatchObject({ result: "voicemail", cost: 0 });
});

it("retains literal caller evidence and never turns a proposal into a confirmed outcome", () => {
  const sample = [
    { speaker: "employee" as const, text: "I booked your appointment. You are happy." },
    { speaker: "caller" as const, text: "Delivery. I am unhappy. My case is case-18. Call me back." },
  ];
  expect(callNotes(sample)).toEqual({
    topic: "delivery",
    caseId: "case-18",
    callback: true,
    optOut: null,
    sentiment: "negative",
    outcome: "callback requested",
    summary: "Delivery. I am unhappy. My case is case-18. Call me back.",
  });
  expect(
    callNotes([...sample, { speaker: "caller", text: "Do not call me again. Call me back." }]),
  ).toMatchObject({
    callback: false,
    optOut: true,
    outcome: "opted out",
  });
  expect(callNotes([sample[0]!])).toEqual({
    topic: null,
    caseId: null,
    callback: null,
    optOut: null,
    sentiment: null,
    outcome: null,
    summary: null,
  });
  for (const text of [
    "Do I have a refund?",
    "Don't call me back.",
    "I am not happy.",
    "No appointment.",
    "If I am happy, call me back.",
  ]) {
    const result = callNotes([{ speaker: "caller", text }]);
    expect(result.sentiment).toBeNull();
    expect(result.topic).toBeNull();
    expect(result.callback).not.toBe(true);
  }
});

it("requires a separate disclosure, binds purpose and withdraws recording access", () => {
  const v = createRecording(auth, true, issueNotice(auth, 100), 110, secret);
  expect(v.consent).toMatchObject({
    basis: "explicit permission",
    purpose: "trial playback",
    at: 110,
    disclosedAt: 100,
    notice: "synthetic-recording-v2",
  });
  expect(() => withdrawRecording(v, { ...auth, owner: false }, 115)).toThrow();
  expect(() => withdrawRecording(v, { ...auth, tenant: "other" }, 115)).toThrow();
  expect(v.sealed).not.toBeNull();
  withdrawRecording(v, auth, 120);
  expect(v.sealed).toBeNull();
  expect(v.audit.at(-1)).toEqual({ actor: auth.actor, at: 120, event: "withdrawn" });
  expect(() => download(v, auth, 121, secret)).toThrow();
});
