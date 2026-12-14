import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/phone/turn/route";

const { rpc, runBrain, getEmployee } = vi.hoisted(() => ({
  rpc: vi.fn(), runBrain: vi.fn(), getEmployee: vi.fn(),
}));
vi.mock("@/lib/supabase/service", () => ({ createSupabaseServiceClient: () => ({ rpc }) }));
vi.mock("@/lib/brain/repository", () => ({ getConversationById: async () => ({
  id: conversation, organizationId: organization, employeeId: employee, channel: "phone", status: "open",
}) }));
vi.mock("@/lib/brain", () => ({ runBrain }));
vi.mock("@/lib/data/employees", () => ({ getEmployee }));
vi.mock("@/lib/data/orgs", () => ({ getOrganizationName: async () => "Acme" }));

const organization = "11111111-1111-4111-8111-111111111111";
const employee = "22222222-2222-4222-8222-222222222222";
const conversation = "33333333-3333-4333-8333-333333333333";
const key = "fixture-key-".repeat(4);
function post(body: unknown, credential = key) {
  return POST(new Request("https://example.test/api/phone/turn", {
    method: "POST", headers: { authorization: "Bearer " + credential, "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("EXOTEL_ORGANIZATION_ID", organization);
  vi.stubEnv("EXOTEL_EMPLOYEE_ID", employee);
  vi.stubEnv("PHONE_SPEECH_BRIDGE_KEY", key);
  getEmployee.mockResolvedValue({ name: "Aria", organizationId: organization, id: employee, status: "active" });
});
afterEach(() => vi.unstubAllEnvs());

it("requires a bridge credential, an active employee and the server-side binding", async () => {
  expect((await post({ legId: "leg", turn: 0 }, "wrong")).status).toBe(401);
  expect((await post({ legId: "leg", turn: 1, text: "hello", employeeId: employee })).status).toBe(400);
  expect(getEmployee).not.toHaveBeenCalled();
  getEmployee.mockResolvedValue({ status: "draft" });
  expect((await post({ legId: "leg", turn: 0 })).status).toBe(404);
  expect(rpc).not.toHaveBeenCalled();
});
it("generates a spoken reply once and replays the saved result on redelivery", async () => {
  rpc.mockResolvedValueOnce({ data: { kind: "generate", conversationId: conversation } })
    .mockResolvedValueOnce({ data: true })
    .mockResolvedValueOnce({ data: { kind: "reply", text: "A red sari costs ₹200." } });
  runBrain.mockResolvedValue({ text: "A red sari costs ₹200." });
  const body = { legId: "leg", turn: 1, text: "What is the price?" };
  for (let i = 0; i < 2; i++) {
    expect(await (await post(body)).json()).toEqual({ turn: 1, text: "A red sari costs ₹200." });
  }
  expect(runBrain).toHaveBeenCalledTimes(1);
  expect(runBrain).toHaveBeenCalledWith(expect.objectContaining({ channel: "phone",
    conversation: expect.objectContaining({ id: conversation, channel: "phone" }) }));
  expect(rpc).toHaveBeenCalledWith("begin_phone_turn", expect.objectContaining({
    p_organization: organization, p_employee: employee, p_leg: "leg", p_turn: 1,
    p_greeting: expect.stringContaining("Aria"), p_direction: "inbound",
  }));
});

it("starts a Telugu-configured call with a Telugu greeting without invoking the Brain", async () => {
  rpc.mockResolvedValue({ data: { kind: "reply", text: "నమస్కారం" } });
  expect((await post({ legId: "leg", turn: 0, language: "te" })).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("begin_phone_turn", expect.objectContaining({
    p_greeting: expect.stringMatching(/^నమస్కారం.*Aria/u), p_direction: "inbound",
  }));
  expect(runBrain).not.toHaveBeenCalled();
});

it.each(["inbound", "outbound"] as const)("writes and replays a terminal %s reply exactly once", async (direction) => {
  rpc.mockResolvedValueOnce({ data: { kind: "generate", conversationId: conversation } })
    .mockResolvedValueOnce({ data: true })
    .mockResolvedValueOnce({ data: { kind: "reply", text: "Goodbye.", endCall: true } });
  runBrain.mockResolvedValue({ text: "Goodbye.", endCall: true });
  const body = { legId: "leg", turn: 1, text: "Goodbye.", ...(direction === "outbound" && { direction }) };
  for (let i = 0; i < 2; i++) {
    expect(await (await post(body)).json()).toEqual({ turn: 1, text: "Goodbye.", endCall: true });
  }
  expect(runBrain).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("finish_phone_turn", {
    p_conversation: conversation, p_turn: 1, p_reply: "Goodbye.", p_end: true,
  });
});

it("finishes a failed generation with a safe reply, keeping the next turn available", async () => {
  rpc.mockResolvedValueOnce({ data: { kind: "generate", conversationId: conversation } })
    .mockResolvedValueOnce({ data: true });
  runBrain.mockRejectedValueOnce(new Error("offline"));
  const response = await post({ legId: "leg", turn: 1, text: "Is it booked?" });
  expect(response.status).toBe(200);
  const { text } = await response.json();
  expect(text).toContain("could not verify");
  expect(rpc).toHaveBeenLastCalledWith("finish_phone_turn", {
    p_conversation: conversation, p_turn: 1, p_reply: text, p_end: false,
  });
});
