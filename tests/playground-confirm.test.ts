import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/employees/[id]/confirm/route";

const mocks = vi.hoisted(() => ({
  getOrganizationContext: vi.fn(),
  getEmployee: vi.fn(),
  getConversationById: vi.fn(),
  confirmBrainAction: vi.fn(),
  service: {},
}));

vi.mock("@/lib/auth/session", () => ({ getOrganizationContext: mocks.getOrganizationContext }));
vi.mock("@/lib/data/employees", () => ({ getEmployee: mocks.getEmployee }));
vi.mock("@/lib/brain/repository", () => ({ getConversationById: mocks.getConversationById }));
vi.mock("@/lib/brain", () => ({ confirmBrainAction: mocks.confirmBrainAction }));
vi.mock("@/lib/supabase/service", () => ({ createSupabaseServiceClient: () => mocks.service }));
vi.mock(import("@/lib/env"), async (importOriginal) => ({
  ...await importOriginal(),
  getSiteUrl: () => undefined,
}));

const organizationId = "org-1";
const employee = { id: "employee-1", organizationId, status: "draft" };
const conversation = { employeeId: employee.id, channel: "internal" };
const body = {
  conversationId: "11111111-1111-4111-8111-111111111111",
  actionId: "22222222-2222-4222-8222-222222222222",
  token: "a".repeat(43),
};

function confirm(origin = "http://localhost:3000") {
  return POST(new Request("http://localhost:3000/api/employees/employee-1/confirm", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ id: employee.id }) });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOrganizationContext.mockResolvedValue({
    supabase: {},
    activeOrganization: { id: organizationId, name: "Test workspace" },
    user: { id: "member-1" },
  });
  mocks.getEmployee.mockResolvedValue(employee);
  mocks.getConversationById.mockResolvedValue(conversation);
});

it("passes the playground action to the shared confirmation flow as the workspace member", async () => {
  const reply = { text: "Follow-up recorded." };
  mocks.confirmBrainAction.mockResolvedValue(reply);

  const response = await confirm();

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ reply });
  expect(mocks.getEmployee).toHaveBeenCalledWith({}, organizationId, employee.id);
  expect(mocks.getConversationById).toHaveBeenCalledWith(mocks.service, body.conversationId, organizationId);
  expect(mocks.confirmBrainAction).toHaveBeenCalledWith(expect.objectContaining({
    conversation,
    actionId: body.actionId,
    token: body.token,
    actor: { type: "user", id: "member-1" },
  }));
});

it.each([
  null,
  { ...conversation, channel: "web" },
  { ...conversation, employeeId: "employee-2" },
])("rejects missing or mismatched playground conversations", async (candidate) => {
  mocks.getConversationById.mockResolvedValue(candidate);

  expect((await confirm()).status).toBe(404);
  expect(mocks.confirmBrainAction).not.toHaveBeenCalled();
});

it("rejects requests without a workspace session", async () => {
  mocks.getOrganizationContext.mockResolvedValue(null);
  expect((await confirm()).status).toBe(401);
  expect(mocks.confirmBrainAction).not.toHaveBeenCalled();
});

it("rejects confirmation from a different origin", async () => {
  expect((await confirm("https://example.org")).status).toBe(403);
  expect(mocks.confirmBrainAction).not.toHaveBeenCalled();
});
