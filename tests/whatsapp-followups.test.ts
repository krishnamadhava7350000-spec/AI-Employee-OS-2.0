import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/whatsapp/webhook/route";
import { sendWhatsAppFollowUpAction } from "@/app/(workspace)/follow-ups/actions";
import { sendWhatsAppFollowup, whatsappSendingSettings } from "@/lib/whatsapp/meta";

const { rpc, requireOrganizationContext } = vi.hoisted(() => ({ rpc: vi.fn(), requireOrganizationContext: vi.fn() }));
vi.mock("@/lib/supabase/service", () => ({ createSupabaseServiceClient: () => ({ rpc }) }));
vi.mock("@/lib/auth/session", () => ({ requireOrganizationContext }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(url); } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const organization = "11111111-1111-4111-8111-111111111111";
const handoff = "22222222-2222-4222-8222-222222222222";
const actor = "33333333-3333-4333-8333-333333333333";
const secret = "test-app-secret".repeat(3);
const verify = "test-verify-token".repeat(3);
const hashKey = "test-recipient-key".repeat(3);
const number = "919000000000";
const url = "https://example.test/api/whatsapp/webhook";
const service = { rpc } as unknown as SupabaseClient;

beforeEach(() => {
  vi.resetAllMocks();
  for (const [name, val] of Object.entries({
    WHATSAPP_ORGANIZATION_ID: organization, WHATSAPP_BUSINESS_ACCOUNT_ID: "1234", WHATSAPP_PHONE_NUMBER_ID: "4321",
    WHATSAPP_APP_SECRET: secret, WHATSAPP_VERIFY_TOKEN: verify, WHATSAPP_RECIPIENT_HASH_KEY: hashKey,
    WHATSAPP_ENABLE_FOLLOWUPS: "true", WHATSAPP_ACCESS_TOKEN: "fixture", WHATSAPP_API_VERSION: "v25.0",
    WHATSAPP_FOLLOWUP_TEMPLATE: "service_followup", WHATSAPP_FOLLOWUP_LANGUAGE: "en",
  })) vi.stubEnv(name, val);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("echoes Meta's subscription challenge only for the configured verify token", async () => {
  const query = new URLSearchParams({ "hub.mode": "subscribe", "hub.challenge": "01234", "hub.verify_token": verify });
  expect(await (await GET(new Request(`${url}?${query}`))).text()).toBe("01234");
  query.set("hub.verify_token", "wrong");
  expect((await GET(new Request(`${url}?${query}`))).status).toBe(403);
});

const reply = { id: "wamid.reply", type: "text", from: number, context: { id: "wamid.original" }, text: { body: "Please explain." } };
function deliver({ account = "1234", phone = "4321", signature, text = reply.text.body }:
  { account?: string; phone?: string; signature?: string; text?: string } = {}) {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{
    id: account, changes: [{ field: "messages", value: {
      metadata: { phone_number_id: phone }, messages: [{ ...reply, text: { body: text } }],
    } }],
  }] });
  const proof = signature ?? "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  return POST(new Request(url, { method: "POST", body, headers: { "X-Hub-Signature-256": proof } }));
}

it("verifies the raw event, matches business and number, and sends only a recipient hash to the database", async () => {
  expect((await deliver({ signature: "sha256=" + "0".repeat(64) })).status).toBe(401);
  expect((await deliver({ account: "999" })).status).toBe(200);
  expect((await deliver({ phone: "999" })).status).toBe(200);
  expect((await deliver({ text: "x".repeat(3200000) })).status).toBe(413);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ data: "recorded" }).mockResolvedValueOnce({ data: "retry" });
  expect((await deliver()).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("record_whatsapp_reply", {
    p_org: organization, p_phone: "4321", p_digest: createHmac("sha256", hashKey).update(number).digest("hex"),
    p_message: reply.id, p_context: reply.context.id, p_text: reply.text.body,
  });
  expect((await deliver()).status).toBe(503);
});

it("sends the configured template only after one reservation and records Meta's acceptance", async () => {
  rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: false });
  const send = vi.fn().mockResolvedValue(Response.json({ messages: [{ id: "wamid.send" }] }));
  vi.stubGlobal("fetch", send);
  const settings = whatsappSendingSettings()!;
  expect(await sendWhatsAppFollowup(service, settings, handoff, actor, number)).toBe("accepted");
  expect(await sendWhatsAppFollowup(service, settings, handoff, actor, number)).toBe("ineligible");
  expect(send).toHaveBeenCalledTimes(1);
  const [endpoint, request] = send.mock.calls[0]!;
  expect(endpoint).toBe("https://graph.facebook.com/v25.0/4321/messages");
  expect(JSON.parse(request.body)).toEqual({
    messaging_product: "whatsapp", recipient_type: "individual", to: number,
    type: "template", template: { name: "service_followup", language: { code: "en" } },
  });
  expect(JSON.stringify(rpc.mock.calls)).not.toContain(number);
  expect(rpc).toHaveBeenCalledWith("finish_whatsapp_followup", expect.objectContaining({ p_message: "wamid.send", p_state: "accepted" }));
});

it("leaves a lost response uncertain and makes no automatic retry", async () => {
  rpc.mockResolvedValue({ data: true });
  const send = vi.fn().mockRejectedValue(new Error("lost response"));
  vi.stubGlobal("fetch", send);
  expect(await sendWhatsAppFollowup(service, whatsappSendingSettings()!, handoff, actor, number)).toBe("uncertain");
  expect(rpc).toHaveBeenLastCalledWith("finish_whatsapp_followup", expect.objectContaining({ p_state: "uncertain" }));
  expect(send).toHaveBeenCalledTimes(1);
});

it("blocks the submission without a manager, workspace binding, explicit consent or feature enablement", async () => {
  const form = new FormData();
  form.set("id", handoff);
  form.set("recipient", "+" + number);
  requireOrganizationContext.mockResolvedValue({ role: "member", activeOrganization: { id: organization }, user: { id: actor } });
  await expect(sendWhatsAppFollowUpAction(form)).rejects.toThrow(/unavailable/);
  requireOrganizationContext.mockResolvedValue({ role: "admin", activeOrganization: { id: organization }, user: { id: actor } });
  await expect(sendWhatsAppFollowUpAction(form)).rejects.toThrow(/opted\+in/);
  form.set("optIn", "yes");
  requireOrganizationContext.mockResolvedValue({ role: "admin", activeOrganization: { id: handoff }, user: { id: actor } });
  await expect(sendWhatsAppFollowUpAction(form)).rejects.toThrow(/unavailable/);
  requireOrganizationContext.mockResolvedValue({ role: "admin", activeOrganization: { id: organization }, user: { id: actor } });
  vi.stubEnv("WHATSAPP_ENABLE_FOLLOWUPS", "false");
  await expect(sendWhatsAppFollowUpAction(form)).rejects.toThrow(/unavailable/);
  expect(rpc).not.toHaveBeenCalled();
});
