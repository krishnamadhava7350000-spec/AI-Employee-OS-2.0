import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { confirmBrainAction, runBrain } from "@/lib/brain";
import type { ConversationRecord } from "@/lib/brain/repository";
import { bookCalendarSlot, checkCalendarSlot } from "@/lib/calendar/booking";
import type { EmployeeRecord } from "@/lib/data/employees";
import { FakeSupabase } from "./helpers/fake-supabase";

const org = "11111111-1111-4111-8111-111111111111";
const employeeId = "22222222-2222-4222-8222-222222222222";
const conversationId = "33333333-3333-4333-8333-333333333333";
const actionKey = "44444444-4444-4444-8444-444444444444";
const calendarId = "workspace-calendar@example.test";
const key = generateKeyPairSync("rsa", { modulusLength: 1024 }).privateKey.export({ format: "pem", type: "pkcs8" });
const tomorrow = Date.now() + 24 * 60 * 60_000;
const slot = { start: new Date(tomorrow).toISOString(), end: new Date(tomorrow + 30 * 60_000).toISOString() };
const config = { organizationId: org, employeeId, conversationId, idempotencyKey: actionKey };
const token = () => Response.json({ access_token: "fixture" });
const free = () => Response.json({ calendars: { [calendarId]: { busy: [] } } });
const eventId = "aeo" + actionKey.replaceAll("-", "");
const booked = (id = eventId) => Response.json({
  id, status: "confirmed", start: { dateTime: slot.start }, end: { dateTime: slot.end },
});

beforeEach(() => {
  vi.stubEnv("GOOGLE_CALENDAR_ENABLED", "true");
  vi.stubEnv("GOOGLE_CALENDAR_ORGANIZATION_ID", org);
  vi.stubEnv("GOOGLE_CALENDAR_ID", calendarId);
  vi.stubEnv("GOOGLE_CALENDAR_TIME_ZONE", "Asia/Kolkata");
  vi.stubEnv("GOOGLE_CALENDAR_SERVICE_ACCOUNT_JSON", JSON.stringify({
    client_email: "service@example.test", private_key: key,
  }));
  vi.stubEnv("EXPLABS_API_KEY", "");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function sql() {
  const rpc = vi.fn().mockResolvedValue({ data: true });
  return { rpc, context: { ...config, service: { rpc } as unknown as SupabaseClient } };
}

it("reports availability for the correct calendar without reserving or inserting", async () => {
  const { rpc, context } = sql();
  const fetchFixture = vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(free());
  vi.stubGlobal("fetch", fetchFixture);
  expect(await checkCalendarSlot.execute(context, slot)).toMatchObject({ verified: true, summary: expect.stringContaining("is available") });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("calendar_slot_clear", expect.objectContaining({ p_start: slot.start }));
  expect(fetchFixture.mock.calls.map(([url]) => url)).toEqual([
    "https://oauth2.googleapis.com/token", "https://www.googleapis.com/calendar/v3/freeBusy",
  ]);
});

it("rechecks the exact slot and releases the hold if another event already took it", async () => {
  const { rpc, context } = sql();
  const fetchFixture = vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(Response.json({
    calendars: { [calendarId]: { busy: [slot] } },
  }));
  vi.stubGlobal("fetch", fetchFixture);
  await expect(bookCalendarSlot.execute(context, slot)).rejects.toThrow("unavailable");
  expect(rpc).toHaveBeenLastCalledWith("finish_calendar_booking", { p_key: actionKey, p_org: org, p_state: "rejected" });
  expect(fetchFixture).toHaveBeenCalledTimes(2);
});

it("reconciles a lost insert response by looking up the same event ID without sending another insert", async () => {
  const { rpc, context } = sql();
  const fetchFixture = vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(free())
    .mockRejectedValueOnce(new Error("lost response")).mockResolvedValueOnce(booked());
  vi.stubGlobal("fetch", fetchFixture);

  expect(await bookCalendarSlot.execute(context, slot)).toMatchObject({ verified: true });
  const [, , insert, lookup] = fetchFixture.mock.calls;
  expect(insert?.[0]).toContain("/events?sendUpdates=none");
  expect(JSON.parse(insert?.[1].body)).toEqual({
    id: eventId, summary: "AI Employee OS appointment",
    start: { dateTime: slot.start }, end: { dateTime: slot.end },
    visibility: "private", transparency: "opaque",
  });
  expect(lookup?.[0]).toContain("/events/" + eventId);
  expect(lookup?.[1].method).toBe("GET");
  expect(fetchFixture).toHaveBeenCalledTimes(4);
  expect(rpc).toHaveBeenLastCalledWith("finish_calendar_booking", { p_key: actionKey, p_org: org, p_state: "booked" });
});

it("keeps an unverifiable insert uncertain and blocks repeat requests for that interval", async () => {
  const { rpc, context } = sql();
  const fetchFixture = vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(free())
    .mockResolvedValueOnce(booked("wrong-id")).mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", fetchFixture);
  await expect(bookCalendarSlot.execute(context, slot)).rejects.toThrow("not verified");
  expect(rpc).toHaveBeenLastCalledWith("finish_calendar_booking", { p_key: actionKey, p_org: org, p_state: "uncertain" });
});

it.each([false, true])("uses the confirmation lifecycle with changed calendar %s", async (calendarChanged) => {
  const fake = new FakeSupabase();
  const service = fake as unknown as SupabaseClient;
  const fetchFixture = vi.fn();
  vi.stubGlobal("fetch", fetchFixture);
  const employee: EmployeeRecord = {
    id: employeeId, organizationId: org, publicId: employeeId, name: "Aria", roleTitle: "Assistant",
    allowedTools: ["book_calendar_slot"], goals: [], languages: ["en"], greeting: "", status: "active",
    persona: "Helpful assistant", tone: "Friendly", knowledgeAccess: "all",
    escalationMessage: "Ask a teammate", widgetEnabled: true, allowedOrigins: [],
    createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
  };
  const conversation: ConversationRecord = {
    id: conversationId, employeeId, organizationId: org, channel: "web", status: "open", sessionId: null,
  };
  const context = { service, employee, conversation, actor: { type: "customer" as const, id: "fixture" } };
  const proposal = await runBrain({
    ...context, organizationName: "Acme", channel: "web", userText: "Please book tomorrow's appointment.",
    provider: {
      id: "fixture", label: "Fixture", capabilities: ["text-generation"],
      generateChat: async () => ({ text: "", model: "fixture", providerId: "fixture", finishReason: "tool_calls",
        toolCalls: [{ id: "tool", name: "book_calendar_slot", arguments: JSON.stringify(slot) }] }),
    },
  });
  expect(proposal.action).toMatchObject({ status: "awaiting_confirmation", summary: expect.stringContaining("Asia/Kolkata") });
  expect(fetchFixture).not.toHaveBeenCalled();
  const confirm = () => confirmBrainAction({
    ...context, organizationName: "Acme", actionId: proposal.action!.id, token: proposal.action!.token!,
  });
  if (calendarChanged) {
    vi.stubEnv("GOOGLE_CALENDAR_ID", "different@example.test");
    await expect(confirm()).rejects.toThrow("no longer permitted");
    expect(fetchFixture).not.toHaveBeenCalled();
    return;
  }
  const original = fake.rpc.bind(fake);
  vi.spyOn(fake, "rpc").mockImplementation(async (name, args) => (
    ["reserve_calendar_booking", "finish_calendar_booking"].includes(name) ? { data: true, error: null } : original(name, args)
  ));
  fetchFixture.mockResolvedValueOnce(token()).mockResolvedValueOnce(free());
  fetchFixture.mockImplementationOnce(async (_url, request) => booked(JSON.parse(request.body).id));
  expect(await confirm()).toMatchObject({ action: { status: "executed" }, text: expect.stringContaining("Your appointment is booked") });
  await expect(confirm()).rejects.toThrow("no longer valid");
  expect(fetchFixture.mock.calls.filter(([url]) => url.includes("/events?"))).toHaveLength(1);
});
