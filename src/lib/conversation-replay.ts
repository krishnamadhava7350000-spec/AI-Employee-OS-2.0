import type { ConversationAction, ConversationMessage, ConversationSummary } from "@/lib/data/conversations";

const toolLabels: Readonly<Record<string, string>> = {
  request_human_handoff: "Human handoff",
  check_calendar_slot: "Calendar availability",
  book_calendar_slot: "Calendar booking",
};

const states: Readonly<Record<string, { label: string; className: string }>> = {
  proposed: { label: "Awaiting approval", className: "badge badge-warn" },
  confirmed: { label: "Approved", className: "badge" },
  executing: { label: "Running", className: "badge" },
  executed: { label: "Executed", className: "badge badge-accent" },
  failed: { label: "Failed", className: "badge badge-warn" },
  uncertain: { label: "Outcome uncertain", className: "badge badge-warn" },
  cancelled: { label: "Cancelled", className: "badge" },
  expired: { label: "Approval expired", className: "badge" },
};

export function actionPresentation(action: ConversationAction) {
  const state = Object.hasOwn(states, action.status) ? states[action.status] : undefined;
  return {
    tool: (Object.hasOwn(toolLabels, action.tool_name) ? toolLabels[action.tool_name] : undefined) ?? "Employee action",
    label: state?.label ?? "Unknown outcome",
    className: state?.className ?? "badge",
  };
}

export type ReplayEvent = {
  id: string;
  anchor: string;
  kind: "message" | "action";
  at: string;
  title: string;
  detail: string;
};

export function buildConversationReplay(
  conversation: Pick<ConversationSummary, "channel" | "employeeName">,
  messages: ConversationMessage[],
  actions: ConversationAction[],
): ReplayEvent[] {
  const speakers: Record<ConversationMessage["role"], string> = {
    user: conversation.channel === "internal" ? "Tester" : "Customer",
    assistant: conversation.employeeName,
    system: "System",
    tool: "Tool",
  };

  const events: ReplayEvent[] = messages.map((message) => ({
    id: `message-${message.id}`,
    anchor: `message-${message.id}`,
    kind: "message",
    at: message.createdAt,
    title: speakers[message.role] ?? "Message",
    detail: message.content.length > 240 ? `${message.content.slice(0, 240)}…` : message.content,
  }));

  for (const action of actions) {
    const { tool, label } = actionPresentation(action);
    const anchor = `action-${action.id}`;
    const recordedAt = Date.parse(action.created_at);
    const confirmedAt = action.confirmed_at === null ? NaN : Date.parse(action.confirmed_at);
    const updatedAt = Date.parse(action.updated_at);

    if (recordedAt < updatedAt) {
      events.push({ id: `${anchor}-recorded`, anchor, kind: "action", at: action.created_at, title: tool, detail: "Action recorded" });
    }
    if (Number.isFinite(confirmedAt) && confirmedAt < updatedAt && action.confirmed_at) {
      events.push({ id: `${anchor}-approved`, anchor, kind: "action", at: action.confirmed_at, title: tool, detail: "Approval recorded" });
    }
    events.push({ id: anchor, anchor, kind: "action", at: action.updated_at, title: tool, detail: label });
  }

  return events.sort((left, right) => Date.parse(left.at) - Date.parse(right.at));
}
