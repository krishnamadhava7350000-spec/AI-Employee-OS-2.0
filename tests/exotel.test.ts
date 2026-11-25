import { afterEach, expect, it, vi } from "vitest";
import { readExotelCall } from "@/lib/phone/exotel";

const config = {
  account: "fixture", key: "fixture-key", token: "fixture-token", phoneSid: "fixture-line",
  employeeId: "11111111-1111-4111-8111-111111111111",
  organizationId: "22222222-2222-4222-8222-222222222222",
};
const sid = "b6cfaf5f5cef3ca0fc937749ef96d245";
const call = {
  Sid: sid, AccountSid: config.account, PhoneNumberSid: config.phoneSid,
  Direction: "inbound", DateUpdated: "2026-11-25 12:00:00", Duration: "17",
  Status: "completed", RecordingUrl: "private-recording", From: "private-caller",
};
afterEach(() => vi.unstubAllGlobals());

it("reads the Mumbai call-details endpoint and maps only workspace history fields", async () => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ Call: call }));
  vi.stubGlobal("fetch", fetchMock);
  expect(await readExotelCall(config, sid)).toEqual({
    p_organization_id: config.organizationId, p_employee_id: config.employeeId,
    p_carrier: "exotel", p_carrier_call_id: sid, p_direction: "inbound",
    p_status: "completed", p_occurred_at: "2026-11-25T06:30:00.000Z", p_duration_seconds: 17,
  });
  expect(fetchMock).toHaveBeenCalledWith(`https://api.in.exotel.com/v1/Accounts/fixture/Calls/${sid}.json`,
    expect.objectContaining({ redirect: "error", cache: "no-store" }));
});

it.each([{ PhoneNumberSid: "other" }, { AccountSid: "other" }, { Sid: "a".repeat(32) }])(
  "rejects carrier records outside the configured binding", async (change) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ Call: { ...call, ...change } })));
    await expect(readExotelCall(config, sid)).rejects.toThrow("configured line");
  },
);
