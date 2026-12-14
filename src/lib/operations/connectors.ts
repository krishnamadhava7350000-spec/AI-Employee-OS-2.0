import "server-only";
import { createHmac, timingSafeEqual, createHash } from "node:crypto";
import { z } from "zod";

export type Receiver = (request: Request) => Promise<Response>;
const root = "https://fixtures.invalid";
const input = z.strictObject({ caseId: z.string().regex(/^case-[0-9]{1,6}$/) });
const answer = z.strictObject({ state: z.enum(["open", "closed", "pending"]), caseId: input.shape.caseId });
const result = z.strictObject({
  caseId: input.shape.caseId,
  status: z.enum(["answered", "no answer", "voicemail"]),
  seconds: z.number().int().min(0).max(300),
});
export type Result = z.infer<typeof result>;
type Field = keyof Result;
export type Destination = "crm" | "sheets" | "slack" | "email" | "webhook" | "whatsapp";
export type Target = { destination: Destination; when: Result["status"]; fields: Field[] };
function sign(body: string, key: string) {
  if (key.length < 32) throw Error("Signing key unavailable");
  return createHmac("sha256", key).update(body).digest("hex");
}
export function verify(body: string, signature: string, key: string) {
  return (
    /^[0-9a-f]{64}$/.test(signature) &&
    timingSafeEqual(Buffer.from(sign(body, key), "hex"), Buffer.from(signature, "hex"))
  );
}
// No arbitrary caller-specified URL, authorization header, response body or retry.
async function once(
  path: string,
  method: "GET" | "POST",
  body: string | undefined,
  headers: Record<string, string>,
  receive: Receiver,
  limit: number,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), limit);
  const timeout = new Promise<never>((_, reject) =>
    controller.signal.addEventListener("abort", () => reject(Error("timeout")), { once: true }),
  );
  try {
    const request = new Request(root + path, {
      method,
      body,
      headers,
      redirect: "error",
      signal: controller.signal,
    });
    const send = async () => {
      const response = await receive(request);
      if (!response.ok) return { kind: "rejected" } as const;
      const reader = response.body?.getReader();
      let text = "";
      if (reader) {
        const decoder = new TextDecoder();
        let total = 0;
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          total += value.length;
          if (total > 4096) {
            void reader.cancel();
            return { kind: "invalid" } as const;
          }
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
      }
      return { kind: "ok", text } as const;
    };
    return await Promise.race([send(), timeout]);
  } catch {
    return { kind: controller.signal.aborted ? "timeout" : "uncertain" } as const;
  } finally {
    clearTimeout(timer);
  }
}
export async function lookup(
  method: "GET" | "POST",
  params: unknown,
  secret: string,
  receive: Receiver,
  timeout = 10000,
) {
  const { caseId } = input.parse(params);
  if (!secret) throw Error("Credential required");
  const response = await once(
    "/case" + (method === "GET" ? "?caseId=" + caseId : ""),
    method,
    method === "POST" ? JSON.stringify({ caseId }) : undefined,
    { authorization: "Bearer " + secret, "content-type": "application/json" },
    receive,
    Math.min(timeout, 10000),
  );
  if (response.kind !== "ok") return { kind: response.kind };
  try {
    const info = answer.parse(JSON.parse(response.text));
    if (info.caseId === caseId) return { kind: "verified", value: info };
  } catch {}
  return { kind: "ungrounded" };
}
export async function deliver(
  data: Result,
  targets: Target[],
  permission: boolean,
  recipientName: string | undefined,
  secret: string,
  receive: Receiver,
) {
  const clean = result.parse(data);
  if (targets.length > 10) throw Error("Too many destinations");
  const receipts = [];
  for (const target of targets) {
    const destination = target.destination;
    const mode =
      destination === "webhook" || destination === "slack" || destination === "sheets"
        ? "webhook"
        : "mock native";
    if (!permission || target.when !== clean.status) {
      receipts.push({ destination, mode, status: "filtered" });
      continue;
    }
    const selected = Object.fromEntries(
      target.fields.filter((f) => Object.hasOwn(clean, f)).map((f) => [f, clean[f]]),
    );
    const payload =
      destination === "whatsapp"
        ? { template: "call_followup", variables: [recipientName?.trim() || "there"], ...selected }
        : selected;
    const body = JSON.stringify(payload);
    const reply = await once(
      "/" + destination,
      "POST",
      body,
      { "content-type": "application/json", "x-signature": sign(body, secret) },
      receive,
      5000,
    );
    receipts.push({ destination, mode, status: reply.kind === "ok" ? "delivered" : reply.kind });
  }
  return receipts;
}
export function mockReceiver(
  secret: string,
  capture: (destination: string, payload: unknown) => void,
): Receiver {
  return async (request) => {
    const url = new URL(request.url);
    if (url.origin !== root) return new Response(null, { status: 403 });
    if (url.pathname === "/case") {
      if (request.headers.get("authorization") !== "Bearer " + secret)
        return new Response(null, { status: 401 });
      const { caseId } = input.parse(
        request.method === "GET" ? Object.fromEntries(url.searchParams) : await request.json(),
      );
      return Response.json({ caseId, state: "open" });
    }
    const body = await request.text();
    if (!verify(body, request.headers.get("x-signature") ?? "", secret))
      return new Response(null, { status: 403 });
    capture(url.pathname, JSON.parse(body));
    return new Response(null, { status: 204 });
  };
}

// Only the test store's own typed schema is supported. Changing a contract
// invalidates the previous review. Unknown writes stay locked for reconciliation.
export type Contract = {
  approved: string | null;
  tested: string | null;
  writes: Record<string, "pending" | "uncertain" | "completed">;
};
export const newContract = (): Contract => ({ approved: null, tested: null, writes: {} });
function fingerprint(keys: string[]) {
  return createHash("sha256")
    .update(JSON.stringify([...keys].sort()))
    .digest("hex");
}
export function inspectStore(s: Contract, sample: unknown) {
  if (typeof sample !== "object" || !sample || Array.isArray(sample)) throw Error("Invalid store response");
  const version = fingerprint(Object.keys(sample));
  const changed = s.approved !== version;
  if (changed) s.approved = null;
  s.tested = answer.safeParse(sample).success ? version : null;
  return changed || s.tested === null;
}
export function publishStore(s: Contract) {
  if (!s.tested) throw Error("Retest the typed read first");
  s.approved = s.tested;
}
export async function writeStore(s: Contract, id: string, send: () => Promise<boolean>) {
  if (
    !s.approved ||
    s.tested !== s.approved ||
    !input.shape.caseId.safeParse(id).success ||
    Object.hasOwn(s.writes, id)
  )
    throw Error("Operation locked");
  s.writes[id] = "pending";
  try {
    s.writes[id] = (await send()) ? "completed" : "uncertain";
  } catch {
    s.writes[id] = "uncertain";
  }
  return s.writes[id];
}
