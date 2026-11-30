import { describe, expect, it } from "vitest";
import { buildConversationReplay } from "@/lib/conversation-replay";
import type { ConversationAction, ConversationMessage } from "@/lib/data/conversations";

const employee = { channel: "internal", employeeName: "Front desk" } as const;
const action: ConversationAction = {
  id: "booking",
  tool_name: "book_calendar_slot",
  status: "uncertain",
  created_at: "2026-11-30T10:01:00Z",
  confirmed_at: "2026-11-30T10:02:00Z",
  updated_at: "2026-11-30T10:03:00Z",
};

function message(id: string, role: ConversationMessage["role"], createdAt: string) {
  return { id, role, createdAt, content: `Message ${id}`, metadata: {}, citations: [] };
}

describe("conversation replay", () => {
  it("interleaves recorded action transitions with the corresponding transcript", () => {
    const events = buildConversationReplay(employee, [
      message("reply", "assistant", "2026-11-30T10:04:00Z"),
      message("request", "user", "2026-11-30T10:00:00Z"),
    ], [action]);

    expect(events.map(({ anchor, detail }) => [anchor, detail])).toEqual([
      ["message-request", "Message request"],
      ["action-booking", "Action recorded"],
      ["action-booking", "Approval recorded"],
      ["action-booking", "Outcome uncertain"],
      ["message-reply", "Message reply"],
    ]);
    expect(events[0]?.title).toBe("Tester");
    expect(events[4]?.title).toBe("Front desk");
  });

  it("does not infer an approval and emits one event for an untouched proposal", () => {
    expect(buildConversationReplay(employee, [], [{
      ...action, status: "proposed", confirmed_at: null, updated_at: action.created_at,
    }])).toMatchObject([{ kind: "action", detail: "Awaiting approval" }]);
  });

  it("uses safe labels for unrecognized states and tools", () => {
    expect(buildConversationReplay(employee, [], [{
      ...action, status: "toString", tool_name: "constructor", confirmed_at: null,
      updated_at: action.created_at,
    }])).toMatchObject([{ title: "Employee action", detail: "Unknown outcome" }]);
  });
});
