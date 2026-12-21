"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { randomUUID, randomBytes } from "node:crypto";
import { z } from "zod";
import { loadStudio, initial } from "@/lib/operations/store";
import { apply, recall, trace, TrialError, type Command } from "@/lib/operations/trial";
import { findVoiceCharacter } from "@/lib/voice-catalog";
import {
  linkChannel,
  openRoute,
  delegate,
  performSkill,
  escalate,
  navigateIVR,
  transfer,
} from "@/lib/operations/routing";
import {
  lookup,
  deliver,
  mockReceiver,
  inspectStore,
  publishStore,
  writeStore,
} from "@/lib/operations/connectors";
import {
  mailboxTone,
  syntheticMailbox,
  issueNotice,
  withdrawRecording,
  createRecording,
  expireRecording,
  callNotes,
} from "@/lib/operations/audio";

export async function operate(form: FormData) {
  const path = "/calls/studio";
  const field = (key: string) => String(form.get(key) ?? "");
  const op = field("op");
  const tab = z
    .enum(["plan", "campaign", "memory", "routing", "connections", "recording"])
    .catch("plan")
    .parse(field("tab"));
  const { s, auth, revision, commit } = await loadStudio();
  const key = field("alias");
  let error = "";
  try {
    if (field("tenant") !== auth.tenant || field("version") !== String(revision))
      throw new TrialError("Stale form. Check the latest saved state.");
    const number = (name: string) => Number(field(name));
    const selected = () => z.enum(["sales", "support"]).parse(field("employee"));
    const run = (action: Command) => apply(s, action);
    switch (op) {
      case "reset":
        if (field("confirm") !== "yes") throw new TrialError("Confirm the reset first.");
        for (const k of ["notice", "vault", "report", "route"] as const) delete s[k];
        Object.assign(s, initial(auth.tenant));
        break;
      case "checkout":
        run({ op, ref: randomUUID(), amount: number("amount") });
        break;
      case "kyc":
        run({ op, decision: z.enum(["submit", "verify", "reject"]).parse(field("decision")) });
        break;
      case "renew":
        run({ op, channels: number("channels") });
        break;
      case "settings": {
        const employee = s.profile;
        const voiceId = field("voiceId");
        if (voiceId && !findVoiceCharacter(voiceId))
          throw new TrialError("Choose a voice character from the list.");
        run({
          op,
          voice: z.enum(["default", "bright", "warm", "calm"]).parse(field("voice")),
          tier: z.enum(["standard", "plus"]).parse(field("tier")),
          message: field("message"),
          ...(voiceId ? { voiceId } : {}),
        });
        s.profile = employee;
        s.profiles[employee] = s.settings;
        break;
      }
      case "switch": {
        s.profile = selected();
        s.settings = s.profiles[s.profile] ?? initial(auth.tenant).settings;
        break;
      }
      case "tick":
        run({ op, seconds: number("seconds") });
        if (s.vault) expireRecording(s.vault, s.now);
        break;
      case "schedule":
        run({
          op,
          policy: {
            ...s.policy,
            openingHour: number("open"),
            closingHour: number("close"),
            holidays: field("holidays")
              .split(",")
              .map((x) => x.trim())
              .filter(Boolean),
            attempts: number("attempts"),
            strategy: z.enum(["hourly", "daily", "ladder"]).parse(field("strategy")),
          },
        });
        break;
      case "import": {
        const contacts = field("contacts")
          .trim()
          .split(/\r?\n/)
          .map((line) => {
            const parts = line.split(",").map((x) => x.trim());
            if (parts.length !== 2 || !["yes", "no"].includes(parts[1]!))
              throw new TrialError("Use demo-1,yes or demo-2,no on each line.");
            return { alias: parts[0]!, permission: parts[1] === "yes" };
          });
        run({ op, contacts });
        break;
      }
      case "pause":
        run({ op, value: !s.paused });
        break;
      case "start":
        run({ op });
        break;
      case "mailbox":
        if (mailboxTone(syntheticMailbox()))
          run({ op: "finish", id: number("id"), seconds: 1, result: "voicemail" });
        break;
      case "finish":
        run({
          op,
          id: number("id"),
          seconds: number("seconds"),
          result: z
            .enum(["answered", "no answer", "voicemail", "carrier rejected", "unknown"])
            .parse(field("result")),
        });
        break;
      case "optout":
        run({ op, alias: key });
        delete s.threads[key];
        break;
      case "link": {
        const alias = z
          .string()
          .regex(/^demo-[1-9][0-9]{0,5}$/)
          .parse(key);
        const allowed = s.contacts[alias]?.permission === true && field("permission") === "yes";
        if (!allowed) throw new TrialError("Contact permission and channel permission required.");
        const channel = z.enum(["voice", "messaging", "chat"]).parse(field("channel"));
        const prior = s.threads[alias] ?? {
          tenant: auth.tenant,
          identity: alias,
          channels: ["chat" as const],
          turns: ["chat · I need a quote."],
        };
        const next = linkChannel(prior, { tenant: auth.tenant, identity: alias, consent: allowed }, channel);
        next.turns = [
          ...next.turns,
          channel +
            " · " +
            z.enum(["Please send details", "Thanks", "Contact support"]).parse(field("reply")),
        ].slice(-10);
        s.threads[alias] = next;
        trace(s, alias + " · continued on " + channel);
        break;
      }
      case "remember": {
        if (field("consent") !== "yes") throw new TrialError("Explicit memory permission required.");
        run({
          op,
          alias: key,
          employee: selected(),
          field: z.enum(["course", "city"]).parse(field("field")),
          value: field("value"),
          consent: true,
        });
        break;
      }
      case "forget":
        run({
          op,
          alias: key,
          employee: selected(),
          field: z.enum(["course", "city", "all"]).parse(field("field")),
        });
        break;
      case "callback":
        run({ op, alias: key, employee: selected(), after: number("after") });
        break;
      case "recognize": {
        const info = recall(
          s,
          auth.tenant,
          selected(),
          key,
          z.enum(["inbound", "outbound"]).parse(field("direction")),
        );
        trace(
          s,
          info
            ? info.direction +
                " · " +
                info.identity +
                " · " +
                Object.keys(info.facts).length +
                " available fields"
            : "Unrecognized caller",
        );
        break;
      }
      case "route": {
        const topic = z.enum(["refund", "complaint", "order", "availability"]).parse(field("topic"));
        s.route = openRoute(auth.tenant, "sales", { caseId: "case-1", topic });
        s.route = escalate(s.route, topic, [field("rule")]);
        trace(s, s.route.reason);
        break;
      }
      case "delegate": {
        if (!s.route) throw new TrialError("Open a case first.");
        s.route = delegate(s.route, auth.tenant, selected());
        trace(s, s.route.reason);
        break;
      }
      case "skill-access":
        s.desk.supportAccess = field("support") === "yes";
        trace(s, "Support booking permission · " + (s.desk.supportAccess ? "granted" : "revoked"));
        break;
      case "skill": {
        const target = selected();
        const receipt = performSkill(
          target,
          z.enum(["booking", "refund"]).parse(field("skill")),
          s.desk,
          field("slot"),
        );
        trace(s, target + " · " + receipt.status);
        break;
      }
      case "transfer": {
        if (!s.route) throw new TrialError("Open a case first.");
        const result = await transfer(s.route, z.enum(["blind", "warm"]).parse(field("mode")), {
          connect: async () => (field("busy") === "yes" ? "busy" : "ready"),
          handoff: async (details) => details.caseId === s.route?.context.caseId,
        });
        s.route = result.route;
        trace(s, result.status);
        break;
      }
      case "ivr": {
        const route = await navigateIVR(async (digits) =>
          !digits
            ? "language"
            : field("unknown") === "yes"
              ? "unknown"
              : digits === "12"
                ? "connected"
                : "service",
        );
        trace(s, "IVR " + route.digits.join(" → ") + " · " + route.status);
        break;
      }
      case "lookup":
      case "deliver": {
        const secret = randomBytes(32).toString("hex");
        const deliveries: unknown[] = [];
        const receiver = mockReceiver(secret, (destination, payload) =>
          deliveries.push({ destination, payload }),
        );
        if (op === "lookup") {
          const method = z.enum(["GET", "POST"]).parse(field("method"));
          s.report = JSON.stringify(await lookup(method, { caseId: field("case") }, secret, receiver));
        } else {
          const call = s.calls.find((c) => c.id === number("id"));
          if (!call) throw new TrialError("Choose a finished call first.");
          const status = z.enum(["answered", "no answer", "voicemail"]).parse(call.result);
          const destination = z
            .enum(["crm", "webhook", "slack", "sheets", "whatsapp", "email"])
            .parse(field("destination"));
          const receipts = await deliver(
            { caseId: "case-" + call.id, status, seconds: call.seconds },
            [
              {
                destination,
                when: z.enum(["answered", "no answer", "voicemail"]).parse(field("when")),
                fields: field("timing") === "yes" ? ["status", "seconds"] : ["status"],
              },
            ],
            !!s.contacts[call.alias]?.permission && field("consent") === "yes",
            undefined,
            secret,
            receiver,
          );
          s.report = JSON.stringify({ receipts, deliveries });
        }
        trace(s, "Mock connector · " + op);
        break;
      }
      case "inspect": {
        const changed = inspectStore(
          s.store,
          field("drift") === "yes" ? { reference: "1" } : { caseId: "case-1", state: "open" },
        );
        trace(s, changed ? "Store contract changed · review required" : "Read matches approved contract");
        break;
      }
      case "publish":
        publishStore(s.store);
        trace(s, "Mock contract approved");
        break;
      case "write":
        trace(
          s,
          "Store write · " + (await writeStore(s.store, "case-1", async () => field("timeout") !== "yes")),
        );
        break;
      case "disclose":
        if (s.vault?.sealed || field("disclosed") !== "yes")
          throw new TrialError("Confirm delivery of the test notice.");
        s.notice = issueNotice(auth, s.now);
        trace(s, "Trial recording notice delivered");
        break;
      case "refuse":
        if (!s.notice || s.notice.actor !== auth.actor) throw new TrialError("Review the test notice first.");
        delete s.notice;
        trace(s, "Recording refused · no audio created");
        break;
      case "withdraw":
        if (!s.vault) throw new TrialError("No recording is available.");
        withdrawRecording(s.vault, auth, s.now);
        delete s.notice;
        trace(s, "Recording consent withdrawn · stored audio removed");
        break;
      case "record": {
        if (s.vault?.sealed) throw new TrialError("A recording is already retained.");
        s.vault = createRecording(
          auth,
          field("permission") === "yes",
          s.notice,
          s.now,
          process.env.SUPABASE_SERVICE_ROLE_KEY!,
        );
        delete s.notice;
        trace(s, "Generated a private stereo fixture");
        break;
      }
      case "extract": {
        s.report = JSON.stringify(callNotes([{ speaker: "caller", text: field("line").slice(0, 300) }]));
        trace(s, "Structured outcome updated");
        break;
      }
      default:
        throw new TrialError("Unknown operation.");
    }
    await commit();
  } catch (e) {
    error =
      e instanceof TrialError
        ? e.message
        : "Operation refused. Check inputs, permissions and the current step.";
  }
  revalidatePath(path);
  redirect(path + "?tab=" + tab + (error ? "&error=" + encodeURIComponent(error) : "&saved=1"));
}
