import { describe, expect, it } from "vitest";
import { conversationQuery, formatConversationTime, readConversationFilters } from "@/lib/conversation-filters";

describe("Conversation navigation", () => {
  it("preserves filters through paging and resets the list to its first page when asked", () => {
    const filters = readConversationFilters({ channel: "whatsapp", status: "handoff", review: "knowledge-gap", page: "2" });
    expect(conversationQuery(filters)).toBe("?channel=whatsapp&status=handoff&review=knowledge-gap&page=2");
    expect(conversationQuery(filters, 1)).toBe("?channel=whatsapp&status=handoff&review=knowledge-gap");
  });

  it("ignores unsupported and repeated filter values instead of reflecting them into links", () => {
    const filters = readConversationFilters({ channel: ["phone", "web"], status: "archived", review: "all", page: "1e5" });
    expect(filters.page).toBe(1);
    expect(conversationQuery(filters)).toBe("");
    expect(conversationQuery(filters, 10_000)).toBe("");
  });

  it("shows the Indian calendar date when a UTC event crosses midnight locally", () => {
    expect(formatConversationTime("2026-11-27T20:00:00Z")).toMatch(/28\D+Nov\D+2026/);
  });
});
