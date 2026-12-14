import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requestCallback } from "@/app/(workspace)/calls/actions";
import { POST } from "@/app/api/phone/exotel/outbound/route";
import { hangupRequestedCallback, indianMobile, outboundCarrierSettings, outboundDialEnabled, startRequestedCallback } from "@/lib/phone/outbound";

const { rpc, after, reserveAudioStart, requireOrganizationContext } = vi.hoisted(() => ({
  rpc: vi.fn(), after: vi.fn(), reserveAudioStart: vi.fn(), requireOrganizationContext: vi.fn(),
}));
vi.mock("@/lib/supabase/service", () => ({ createSupabaseServiceClient: () => ({ rpc }) }));
vi.mock("@/lib/auth/session", () => ({ requireOrganizationContext }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(url); } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after }));
vi.mock("@/lib/phone/start-audio", () => ({ reserveAudioStart }));

const organization = "11111111-1111-4111-8111-111111111111";
const employee = "22222222-2222-4222-8222-222222222222";
const actor = "33333333-3333-4333-8333-333333333333";
const id = "44444444-4444-4444-8444-444444444444";
const password = "fixture-password-".repeat(2);
const number = "+919000000000";
const service = { rpc } as unknown as SupabaseClient;
beforeEach(() => {
  vi.resetAllMocks();
  for (const [name, value] of Object.entries({
    EXOTEL_ORGANIZATION_ID: organization, EXOTEL_EMPLOYEE_ID: employee, EXOTEL_ACCOUNT_SID: "account",
    EXOTEL_API_KEY: "fixture", EXOTEL_API_TOKEN: "fixture", EXOTEL_OUTBOUND_EXOPHONE: "line",
    EXOTEL_INBOUND_WEBHOOK_PASSWORD: password, EXOTEL_OUTBOUND_WEBHOOK_ORIGIN: "https://example.test",
    EXOTEL_MEDIA_SIGNING_KEY: "media-key-".repeat(4), PHONE_SPEECH_BRIDGE_KEY: "bridge-key-".repeat(4),
    EXOTEL_MEDIA_WSS_ORIGIN: "wss://example.test", EXOTEL_ENABLE_OUTBOUND_CALLS: "false",
  })) vi.stubEnv(name, value);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("accepts Indian mobile formats, leaving other destinations out of the pilot", () => {
  expect(indianMobile(" +91 (90000) 00000 ")).toBe(number);
  expect(indianMobile("00919000000000")).toBe(number);
  expect(indianMobile("+442079460000")).toBeUndefined();
  expect(indianMobile("112")).toBeUndefined();
  expect(indianMobile("+919000000000,1")).toBeUndefined();
  expect(outboundDialEnabled()).toBeUndefined();
  vi.stubEnv("EXOTEL_ENABLE_OUTBOUND_CALLS", "true");
  expect(outboundDialEnabled()?.organization).toBe(organization);
});

it("reserves once and sends one bounded dial request without persisting the raw number", async () => {
  const calls = vi.fn().mockResolvedValue(Response.json({ data: { leg_sid: "leg-fixture" } }, { status: 202 }));
  vi.stubGlobal("fetch", calls);
  rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: "permitted" }).mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: false });
  const carrier = outboundCarrierSettings()!;
  expect(await startRequestedCallback(service, carrier, { id, number }, actor)).toBe("accepted");
  expect(rpc).toHaveBeenLastCalledWith("record_callback_progress", expect.objectContaining({ p_status: "accepted" }));
  expect(await startRequestedCallback(service, carrier, { id, number }, actor)).toBe("duplicate");
  expect(calls).toHaveBeenCalledTimes(1);
  const [url, request] = calls.mock.calls[0]!;
  expect(url).toBe("https://cpaas-api.in.exotel.com/v2/accounts/account/legs");
  expect(JSON.parse(request.body)).toMatchObject({
    contact_uri: number, exophone: "line", leg_event_endpoint: `https://example.test/api/phone/exotel/outbound?attempt=${id}`,
    time_limit: 300,
  });
  expect(rpc.mock.calls[0]?.[1]).toMatchObject({ p_actor: actor, p_id: id,
    p_digest: createHmac("sha256", password).update(number).digest("hex") });
  expect(JSON.stringify(rpc.mock.calls)).not.toContain(number);
});

it("records an uncertain dial response and sends no retry", async () => {
  const calls = vi.fn().mockRejectedValue(new Error("timeout"));
  vi.stubGlobal("fetch", calls);
  rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: "permitted" }).mockResolvedValue({ data: true });
  expect(await startRequestedCallback(service, outboundCarrierSettings()!, { id, number }, actor)).toBe("uncertain");
  expect(calls).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenLastCalledWith("record_outbound_phone", expect.objectContaining({ p_state: "uncertain" }));
});

it("accepts only authenticated, correlated carrier events and schedules audio after the record is bound", async () => {
  const event = {
    event_sid: "evt", event_name: "leg_answered", event_timestamp: "2026-11-26T00:00:00Z",
    data: { account_sid: "account", exophone: "line", leg_sid: "leg-fixture", contact_uri: number },
  };
  function callback(auth: string) {
    return POST(new Request(`https://example.test/api/phone/exotel/outbound?attempt=${id}`, {
      method: "POST", body: JSON.stringify(event),
      headers: { authorization: auth, "content-type": "application/json", "x-exotel-event-sid": "evt" },
    }));
  }
  expect((await callback("")).status).toBe(401);
  expect(rpc).not.toHaveBeenCalled();
  const auth = "Basic " + Buffer.from("exotel:" + password).toString("base64");
  rpc.mockResolvedValueOnce({ data: false }).mockResolvedValueOnce({ data: true });
  expect((await callback(auth)).status).toBe(404);
  expect(after).not.toHaveBeenCalled();
  const task = vi.fn();
  reserveAudioStart.mockResolvedValue(task);
  expect((await callback(auth)).status).toBe(200);
  expect(reserveAudioStart).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ organization }),
    "leg-fixture", "outbound");
  expect(after).toHaveBeenCalledWith(task);
  for (const status of ["connecting", "ringing"]) {
    event.event_name = "leg_" + status;
    rpc.mockResolvedValueOnce({ data: true });
    expect((await callback(auth)).status).toBe(200);
    expect(rpc).toHaveBeenLastCalledWith("record_callback_progress",
      expect.objectContaining({p_status: status, p_at: event.event_timestamp}));
  }
  expect(after).toHaveBeenCalledTimes(1);
});

it("rejects an operator without the configured workspace role or explicit callback confirmation", async () => {
  const calls = vi.fn();
  vi.stubGlobal("fetch", calls);
  vi.stubEnv("EXOTEL_ENABLE_OUTBOUND_CALLS", "true");
  const form = new FormData();
  form.set("attempt", id);
  form.set("phone", number);
  requireOrganizationContext.mockResolvedValue({ activeOrganization: { id: organization }, role: "member", user: { id: actor } });
  await expect(requestCallback(form)).rejects.toThrow("/calls?callback=unavailable");
  requireOrganizationContext.mockResolvedValue({ activeOrganization: { id: organization }, role: "admin", user: { id: actor } });
  await expect(requestCallback(form)).rejects.toThrow("/calls?callback=invalid");
  form.set("confirmed", "yes");
  requireOrganizationContext.mockResolvedValue({ activeOrganization: { id: employee }, role: "admin", user: { id: actor } });
  await expect(requestCallback(form)).rejects.toThrow("/calls?callback=unavailable");
  expect(rpc).not.toHaveBeenCalled();
  expect(calls).not.toHaveBeenCalled();
});

it.each([[503, "uncertain"], [400, "rejected"], [204, "accepted"]] as const)(
  "replays only confirmed carrier acceptance after HTTP %i", async (status, outcome) => {
    const send = vi.fn().mockResolvedValue(new Response(null, { status }));
    vi.stubGlobal("fetch", send);
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: outcome })
      .mockResolvedValueOnce({ data: false }).mockResolvedValueOnce({ data: outcome });
    for (let i = 0; i < 2; i++) {
      const result = hangupRequestedCallback(service, outboundCarrierSettings()!, "test-leg");
      if (status === 204) await expect(result).resolves.toBeUndefined();
      else await expect(result).rejects.toThrow("unconfirmed");
    }
    expect(send).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenNthCalledWith(2, "phone_hangup_outcome", expect.objectContaining({ p_result: outcome }));
    expect(rpc).toHaveBeenNthCalledWith(4, "phone_hangup_outcome", expect.objectContaining({ p_result: null }));
  },
);


it("never calls the carrier when the final consent check refuses or fails",async()=>{
 const dial=vi.fn();
 vi.stubGlobal("fetch",dial);
 for(const result of [{data:"suppressed"},{data:null,error:{code:"unavailable"}}]){
  rpc.mockResolvedValueOnce({data:true}).mockResolvedValueOnce(result);
  expect(await startRequestedCallback(service,outboundCarrierSettings()!,{id,number},actor)).toBe(result.data??"unavailable");
 }
 expect(dial).not.toHaveBeenCalled();
 expect(JSON.stringify(rpc.mock.calls)).not.toContain(number);
});
