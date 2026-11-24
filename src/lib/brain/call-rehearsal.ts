export const CALL_DIRECTIONS = ["inbound", "outbound"] as const;
export type CallDirection = typeof CALL_DIRECTIONS[number];

export function callRehearsalOpening(
  direction: CallDirection,
  employeeName: string,
  organizationName: string,
): string {
  const introduction = `Hello, I’m ${employeeName}, the AI assistant from ${organizationName}.`;
  return direction === "inbound"
    ? `${introduction} How can I help today?`
    : `${introduction} I’m calling to tell you about what we offer. Is now a good time for a quick introduction?`;
}

export const CALL_REHEARSAL_INSTRUCTIONS: Record<CallDirection, string> = {
  inbound: "The customer called the business. Listen for what they need and answer using the saved knowledge. Ask one focused question if their request is unclear. Do not pitch unrelated offerings.",
  outbound: "The business called the customer. Wait for a clear yes before introducing products or services. A hello alone is not permission: briefly ask if now is a good time. If the customer declines, is busy, or asks to stop, acknowledge politely and end the call without another pitch. If they agree, mention one or two offerings grounded in the saved knowledge and ask if they are interested.",
};
