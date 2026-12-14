import { it, expect, vi } from "vitest";
import {
  openRoute,
  delegate,
  transfer,
  performSkill,
  escalate,
  navigateIVR,
  linkChannel,
  channels,
} from "@/lib/operations/routing";
import {
  newContract,
  inspectStore,
  publishStore,
  writeStore,
  lookup,
  deliver,
  verify,
  mockReceiver,
  type Target,
} from "@/lib/operations/connectors";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes, createHmac } from "node:crypto";

const secret = randomBytes(32).toString("hex");
const order = { caseId: "case-1", topic: "order", payment: "private", notes: "excluded" };
const source = openRoute("org", "sales", order);
const outcome = { caseId: "case-1", status: "answered", seconds: 45 } as const;
it("hands off only approved context, prevents loops, restricts shared skills and escalates refund requests", () => {
  const support = delegate(source, "org", "support");
  expect(support.context).toEqual({ topic: "order", caseId: "case-1" });
  expect(() => delegate(support, "org", "sales")).toThrow();
  expect(() => delegate(source, "another", "staff")).toThrow();
  const desk = { supportAccess: false, slots: {} };
  expect(performSkill("sales", "booking", desk, "10:00").status).toBe("reserved");
  expect(performSkill("support", "booking", desk, "11:00").status).toBe("denied");
  expect(desk.slots).toEqual({ "10:00": "sales" });
  desk.supportAccess = true;
  expect(performSkill("support", "booking", desk, "10:00").status).toBe("occupied");
  expect(performSkill("support", "booking", desk, "11:00").status).toBe("reserved");
  expect(performSkill("support", "refund", desk, "12:00").status).toBe("denied");
  expect(desk.slots).toEqual({ "10:00": "sales", "11:00": "support" });
  expect(escalate(support, "Please REFUND", [])).toMatchObject({
    path: ["sales", "support", "staff"],
    reason: "Refund requires human approval",
  });
  expect(escalate(source, "sensitive claim", ["claim"]).path).toEqual(["sales", "staff"]);
});
it("tests blind and warm mock switchboard delivery with timeout or busy fallback", async () => {
  for (const mode of ["blind", "warm"] as const) {
    const handoff = vi.fn(async (context: unknown) => Boolean(context));
    expect((await transfer(source, mode, { connect: async () => "ready", handoff })).route.path).toEqual([
      "sales",
      "staff",
    ]);
    expect(handoff.mock.calls[0]![0]).toEqual({ topic: "order", caseId: "case-1" });
    expect((await transfer(source, mode, { connect: async () => "busy", handoff })).route).toEqual(source);
    expect(
      (await transfer(source, mode, { connect: () => new Promise(() => {}), handoff }, 5)).route,
    ).toEqual(source);
    expect(handoff).toHaveBeenCalledTimes(1);
  }
});
it("sends only expected IVR selections and terminates on unknown menu, loop and timeout", async () => {
  expect(await navigateIVR(async (d) => (d === "12" ? "connected" : d ? "service" : "language"))).toEqual({
    status: "connected",
    digits: ["1", "2"],
  });
  expect(await navigateIVR(async () => "unfamiliar")).toEqual({ status: "unknown menu", digits: [] });
  expect((await navigateIVR(async () => "language")).status).toBe("step limit");
  expect((await navigateIVR(() => new Promise(() => {}), 5)).status).toBe("timeout");
});
it("continues one authorized identity with the same history and keeps voice and text when video is unavailable", () => {
  const original = {
    tenant: "org",
    identity: "demo-1",
    channels: ["chat" as const],
    turns: ["Need a quote"],
  };
  const auth = { tenant: "org", identity: "demo-1", consent: true };
  const voice = linkChannel(original, auth, "voice");
  expect(linkChannel(voice, auth, "voice")).toEqual({ ...original, channels: ["chat", "voice"] });
  expect(() => linkChannel(original, { ...auth, tenant: "other" }, "voice")).toThrow();
  expect(() => linkChannel(original, { ...auth, consent: false }, "voice")).toThrow();
  expect(channels(true, 0)).toEqual({ video: false, text: true, voice: true });
  expect(channels(false, 1).video).toBe(false);
  expect(channels(true, 1).video).toBe(true);
});
it("calls a loopback HTTP receiver and signs only requested fields", async () => {
  const received: unknown[] = [];
  const server = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    const sig = String(req.headers["x-signature"]);
    received.push({
      valid: createHmac("sha256", secret).update(text).digest("hex") === sig,
      body: JSON.parse(text),
      tampered: verify(text + "!", sig, secret),
    });
    res.writeHead(204);
    res.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error();
    const actual = await deliver(
      outcome,
      [
        { destination: "webhook", when: "answered", fields: ["status"] },
        { destination: "webhook", when: "no answer", fields: ["seconds"] },
      ],
      true,
      undefined,
      secret,
      async (req) =>
        fetch("http://127.0.0.1:" + address.port, {
          method: req.method,
          body: await req.text(),
          headers: req.headers,
          signal: req.signal,
        }),
    );
    expect(actual.map((x) => x.status)).toEqual(["delivered", "filtered"]);
    expect(received).toEqual([{ valid: true, tampered: false, body: { status: "answered" } }]);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
it("issues one typed GET/POST, grounds only correlated results, handles timeout and never exposes credentials", async () => {
  const args = { caseId: "case-1" };
  for (const method of ["GET", "POST"] as const) {
    const seen = vi.fn(mockReceiver(secret, () => {}));
    const answer = await lookup(method, args, secret, seen);
    expect(answer).toEqual({ kind: "verified", value: { caseId: "case-1", state: "open" } });
    expect(JSON.stringify(answer)).not.toContain(secret);
    expect(seen).toHaveBeenCalledTimes(1);
    await expect(lookup(method, { ...args, url: "example" }, secret, seen)).rejects.toThrow();
    expect(
      (await lookup(method, args, secret, async () => Response.json({ caseId: "case-9", state: "open" })))
        .kind,
    ).toBe("ungrounded");
    expect(
      await lookup(method, args, secret, async () => {
        throw Error(secret);
      }),
    ).toEqual({ kind: "uncertain" });
    const hang = vi.fn(() => new Promise<Response>(() => {}));
    expect((await lookup(method, args, secret, hang, 5)).kind).toBe("timeout");
    expect(hang).toHaveBeenCalledTimes(1);
  }
});
it("routes consented, filtered mock templates and native or webhook results with failure receipts", async () => {
  const targets: Target[] = ["whatsapp", "sheets", "crm", "slack", "email"].map((destination) => ({
    destination: destination as Target["destination"],
    when: "answered",
    fields: ["caseId"],
  }));
  const captures: unknown[] = [];
  const receive = mockReceiver(secret, (dest, body) => captures.push([dest, body]));
  await deliver(outcome, targets, false, "Name", secret, receive);
  expect(captures).toEqual([]);
  await deliver({ ...outcome, status: "no answer" }, targets, true, "Name", secret, receive);
  expect(captures).toEqual([]);
  const receipts = await deliver(outcome, targets, true, undefined, secret, receive);
  expect(receipts.map((x) => x.mode)).toEqual([
    "mock native",
    "webhook",
    "mock native",
    "webhook",
    "mock native",
  ]);
  expect(captures[0]).toEqual([
    "/whatsapp",
    { caseId: "case-1", template: "call_followup", variables: ["there"] },
  ]);
  expect(
    (
      await deliver(outcome, targets, true, "Name", secret, async () => new Response(null, { status: 503 }))
    )[0]!.status,
  ).toBe("rejected");
});
it("invalidates changed mock store reads and locks uncertain operations across reloads", async () => {
  const store = newContract(),
    read = { state: "open", caseId: "case-1" };
  inspectStore(store, read);
  publishStore(store);
  expect(inspectStore(store, { ...read, extra: 1 })).toBe(true);
  expect(() => publishStore(store)).toThrow();
  const send = vi.fn(async () => {
    throw Error("unknown");
  });
  await expect(writeStore(store, "case-1", send)).rejects.toThrow();
  inspectStore(store, read);
  publishStore(store);
  expect(await writeStore(store, "case-1", send)).toBe("uncertain");
  await expect(writeStore(JSON.parse(JSON.stringify(store)), "case-1", send)).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
});
