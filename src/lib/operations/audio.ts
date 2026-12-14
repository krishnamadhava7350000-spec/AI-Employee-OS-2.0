import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
const rate = 8000;
const retention = 90 * 86400000;
// Two separate 8 kHz PCM channels make overlap and silence measurable.
// Tones stand for the speakers. No microphone or customer recording is involved.
export function exampleRecording() {
  const samples = rate * 3;
  const wav = Buffer.alloc(44 + samples * 4);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 4, 40);
  for (let n = 0; n < samples; n++) {
    const user = n < rate || (n >= rate * 2 && n < rate * 2.5);
    const agent = n >= rate * 1.25 && n < rate * 2.25;
    if (user) wav.writeInt16LE(Math.round(7000 * Math.sin((2 * Math.PI * 440 * n) / rate)), 44 + n * 4);
    if (agent) wav.writeInt16LE(Math.round(7000 * Math.sin((2 * Math.PI * 660 * n) / rate)), 46 + n * 4);
  }
  return wav;
}
export function measure(wav: Buffer) {
  if (
    wav.length < 44 ||
    wav.toString("ascii", 0, 4) !== "RIFF" ||
    wav.readUInt16LE(20) !== 1 ||
    wav.readUInt16LE(22) !== 2 ||
    wav.readUInt32LE(24) !== rate ||
    wav.readUInt16LE(34) !== 16 ||
    wav.toString("ascii", 36, 40) !== "data" ||
    wav.readUInt32LE(40) !== wav.length - 44
  )
    throw Error("Unsupported PCM");
  const segments: { speaker: string; startMs: number; endMs: number }[] = [];
  const durations = [0, 0];
  for (let channel = 0; channel < 2; channel++) {
    let start: number | null = null;
    for (let n = 44; n <= wav.length; n += 320) {
      let energy = 0;
      for (let i = n + 2 * channel; i + 1 < Math.min(n + 320, wav.length); i += 4)
        energy += wav.readInt16LE(i) ** 2;
      const now = (n - 44) / 32;
      if (energy > 80 * 500 ** 2) {
        start ??= now;
      } else if (start !== null) {
        segments.push({ speaker: channel ? "employee" : "caller", startMs: start, endMs: now });
        durations[channel] = durations[channel]! + now - start;
        start = null;
      }
    }
  }
  return {
    segments: segments.sort((a, b) => a.startMs - b.startMs),
    callerMs: durations[0]!,
    employeeMs: durations[1]!,
    callerShare: durations[0]! / Math.max(1, durations[0]! + durations[1]!),
  };
}
type Authorization = { tenant: string; actor: string; owner: boolean };
type Access = { actor: string; at: number; event: "created" | "downloaded" | "expired" | "withdrawn" };
export type Vault = {
  tenant: string;
  expires: number;
  sealed: string | null;
  consent: {
    at: number;
    actor: string;
    notice: string;
    disclosedAt?: number;
    basis?: string;
    purpose?: string;
  };
  audit: Access[];
};
function derive(secret: string, tenant: string) {
  if (secret.length < 32) throw Error("Missing recording key");
  return Buffer.from(hkdfSync("sha256", secret, tenant, "aios/synthetic-stereo/v1", 32));
}
export type TrialNotice = { actor: string; tenant: string; version: string; at: number };
const noticeVersion = "synthetic-recording-v2";
export function issueNotice(auth: Authorization, now: number): TrialNotice {
  if (!auth.owner || !auth.actor || !auth.tenant || !Number.isSafeInteger(now)) throw Error("Owner required");
  return { actor: auth.actor, tenant: auth.tenant, at: now, version: noticeVersion };
}
export function withdrawRecording(v: Vault, auth: Authorization, now: number) {
  if (
    !auth.owner ||
    !auth.actor ||
    !auth.tenant ||
    auth.tenant !== v.tenant ||
    !v.sealed ||
    !Number.isSafeInteger(now) ||
    now < v.consent.at
  )
    throw Error("Recording unavailable");
  v.sealed = null;
  v.audit.push({ actor: auth.actor, at: now, event: "withdrawn" });
}
export function createRecording(
  auth: Authorization,
  permission: boolean,
  notice: TrialNotice | undefined,
  now: number,
  key: string,
): Vault {
  if (
    !auth.owner ||
    !auth.actor ||
    !auth.tenant ||
    permission !== true ||
    !notice ||
    notice.actor !== auth.actor ||
    notice.tenant !== auth.tenant ||
    notice.version !== noticeVersion ||
    !Number.isSafeInteger(notice.at) ||
    !Number.isSafeInteger(now) ||
    now < notice.at ||
    now - notice.at >= 600000
  )
    throw Error("Recording consent and disclosure required");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derive(key, auth.tenant), nonce);
  const expires = now + retention;
  cipher.setAAD(Buffer.from(auth.tenant + "/" + expires));
  const encrypted = Buffer.concat([cipher.update(exampleRecording()), cipher.final()]);
  return {
    tenant: auth.tenant,
    expires,
    sealed: Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString("base64"),
    consent: {
      actor: auth.actor,
      at: now,
      notice: notice.version,
      disclosedAt: notice.at,
      basis: "explicit permission",
      purpose: "trial playback",
    },
    audit: [{ actor: auth.actor, at: now, event: "created" }],
  };
}
export function expireRecording(v: Vault, now: number) {
  if (v.sealed && now >= v.expires) {
    v.sealed = null;
    v.audit.push({ actor: "retention", at: now, event: "expired" });
  }
}
export function download(v: Vault, auth: Authorization, now: number, key: string) {
  if (!auth.owner || auth.tenant !== v.tenant || !auth.actor) throw Error("Recording unavailable");
  expireRecording(v, now);
  if (!v.sealed) throw Error("Recording expired");
  const bytes = Buffer.from(v.sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", derive(key, v.tenant), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  decipher.setAAD(Buffer.from(v.tenant + "/" + v.expires));
  const wav = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
  v.audit.push({ actor: auth.actor, at: now, event: "downloaded" });
  return wav;
}
// Explicit phrases for the English trial. Keep unknowns empty. Never infer a
// successful booking, approval or payment from an employee's statement.
type Turn = { speaker: "employee" | "caller"; text: string };
export function callNotes(turns: Turn[]) {
  let topic: string | null = null,
    caseId: string | null = null,
    sentiment: string | null = null;
  let callback: boolean | null = null,
    optOut: true | null = null;
  const evidence: string[] = [];
  for (const turn of turns) {
    if (turn.speaker !== "caller") continue;
    for (const raw of turn.text.split(/(?<=[.!?])\s+|\n/)) {
      const phrase = raw.trim().toLowerCase().replace(/[.!]$/, "");
      const subject = /^(?:i need (?:a |an )?)?(refund|appointment|delivery)$/.exec(phrase);
      const id = /^my case is (case-\d{1,6})$/.exec(phrase);
      if (subject) topic = subject[1]!;
      else if (id) caseId = id[1]!;
      else if (phrase === "i am happy" || phrase === "i am unhappy")
        sentiment = phrase === "i am happy" ? "positive" : "negative";
      else if (/^(?:please )?(?:do not|don't|don’t) call(?: me)?(?: again| back)?$/.test(phrase)) {
        optOut = true;
        callback = false;
      } else if (phrase === "no callback") callback = false;
      else if (/^(?:please )?call me back$/.test(phrase) && !optOut) callback = true;
      else continue;
      evidence.push(raw.trim());
    }
  }
  return {
    topic,
    callback,
    caseId,
    sentiment,
    optOut,
    outcome: optOut ? "opted out" : callback ? "callback requested" : null,
    summary: evidence.length ? evidence.join(" ") : null,
  };
}
export function extractArtifact(turns: Turn[]) {
  const { topic, callback } = callNotes(turns);
  return { topic, callback };
}

// Detect the sustained 1 kHz instruction-end marker in the synthetic carrier
// profile. Do not use this narrow tone detector to classify real callers.
export function mailboxTone(samples: Int16Array) {
  let run = 0;
  for (let start = 0; start + 160 <= samples.length; start += 160) {
    let real = 0,
      imaginary = 0,
      power = 0;
    for (let i = 0; i < 160; i++) {
      const n = samples[start + i]!;
      real += n * Math.cos((Math.PI * i) / 4);
      imaginary += n * Math.sin((Math.PI * i) / 4);
      power += n * n;
    }
    run = power > 160 * 500 ** 2 && 2 * (real ** 2 + imaginary ** 2) > 0.9 * 160 * power ? run + 1 : 0;
    if (run >= 12) return true;
  }
  return false;
}
export function syntheticMailbox() {
  return Int16Array.from({ length: 8000 }, (_, i) =>
    i < 4800 ? 0 : Math.round(6000 * Math.sin((Math.PI * i) / 4)),
  );
}
