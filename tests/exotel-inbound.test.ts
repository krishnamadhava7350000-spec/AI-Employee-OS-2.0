import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/phone/exotel/inbound/route";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/service", () => ({ createSupabaseServiceClient: () => ({ rpc }) }));
const organization = "11111111-1111-4111-8111-111111111111";
const employee = "22222222-2222-4222-8222-222222222222";
const password = "test-webhook-credential".repeat(2);
const event = {
  event_sid: "event-fixture",
  event_timestamp: "2026-11-25T01:00:00Z",
  event_name: "leg_answered",
  data: { leg_sid: "leg-fixture", account_sid: "account", exophone: "line", contact_uri: "caller" },
};
function post(body: unknown, headers?: Record<string, string>) {
  return POST(new Request("https://example.test/api/phone/exotel/inbound", {
    method: "POST",
    headers: {
      authorization: "Basic " + Buffer.from("exotel:" + password).toString("base64"),
      "x-exotel-event-sid": event.event_sid, "content-type": "application/json", ...headers,
    },
    body: JSON.stringify(body),
  }));
}
beforeEach(() => {
  vi.stubEnv("EXOTEL_ORGANIZATION_ID", organization);
  vi.stubEnv("EXOTEL_EMPLOYEE_ID", employee);
  vi.stubEnv("EXOTEL_ACCOUNT_SID", "account");
  vi.stubEnv("EXOTEL_INBOUND_EXOPHONE", "line");
  vi.stubEnv("EXOTEL_INBOUND_WEBHOOK_PASSWORD", password);
  rpc.mockReset().mockResolvedValue({ error: null });
});
afterEach(() => vi.unstubAllEnvs());

it("records an authenticated inbound event only against the configured employee", async () => {
  expect((await post({ ...event, organization_id: "foreign" })).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("record_phone_call_event", {
    p_organization_id: organization, p_employee_id: employee, p_carrier: "exotel-leg",
    p_carrier_call_id: "leg-fixture", p_direction: "inbound", p_status: "answered",
    p_occurred_at: event.event_timestamp, p_duration_seconds: null,
  });
});
it("requires configuration, authentication, line binding and matching event headers", async () => {
  expect((await post(event, { authorization: "" })).status).toBe(401);
  expect((await post(event, { "x-exotel-event-sid": "another" })).status).toBe(400);
  for (const change of [{ account_sid: "another" }, { exophone: "another" }, { direction: "outbound" }]) {
    expect((await post({ ...event, data: { ...event.data, ...change } })).status).toBe(403);
  }
  vi.stubEnv("EXOTEL_INBOUND_WEBHOOK_PASSWORD", "");
  expect((await post(event)).status).toBe(503);
  expect(rpc).not.toHaveBeenCalled();
});
it("bounds request bodies and acknowledges unused events without writing", async () => {
  expect((await post({ ...event, extra: "a".repeat(17000) })).status).toBe(413);
  expect((await post({ ...event, event_name: "say_completed" })).status).toBe(200);
  expect(rpc).not.toHaveBeenCalled();
});
it("leaves unknown terminal outcomes unspecified and permits carrier retry on database failure", async () => {
  rpc.mockResolvedValue({ error: { code: "unavailable" } });
  expect((await post({ ...event, event_name: "leg_terminated" })).status).toBe(503);
  expect(rpc).toHaveBeenCalledWith("record_phone_call_event", expect.objectContaining({ p_status: "ended" }));
});
