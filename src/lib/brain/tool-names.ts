export const TOOL_NAMES = ["request_human_handoff", "check_calendar_slot", "book_calendar_slot"] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export function isToolName(value: string): value is ToolName {
  return (TOOL_NAMES as readonly string[]).includes(value);
}


export const TOOL_HELP: Record<ToolName, string> = {
  request_human_handoff: "Records a handoff after customer confirmation.",
  check_calendar_slot: "Checks an exact time range in the connected calendar.",
  book_calendar_slot: "Creates a calendar event after the customer confirms the exact time range.",
};
