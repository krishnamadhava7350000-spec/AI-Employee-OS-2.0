export const CALL_DIRECTIONS = ["inbound", "outbound"] as const;
export type CallDirection = typeof CALL_DIRECTIONS[number];

export function callRehearsalOpening(
  direction: CallDirection,
  employeeName: string,
  organizationName: string,
  requestedCallback = false,
): string {
  const introduction = `Hello, I’m ${employeeName}, the AI assistant from ${organizationName}.`;
  if (direction === "outbound" && requestedCallback) {
    return `${introduction} You asked us to call you back. Is now a good time to talk?`;
  }
  return direction === "inbound"
    ? `${introduction} How can I help today?`
    : `${introduction} I’m calling to tell you about what we offer. Is now a good time for a quick introduction?`;
}

export const CALL_REHEARSAL_INSTRUCTIONS: Record<CallDirection, string> = {
  inbound: "The customer called the business. Listen for what they need and answer using the saved knowledge. Ask one focused question if their request is unclear. Do not pitch unrelated offerings.",
  outbound: "The business called the customer. Wait for a clear yes before introducing products or services. A hello alone is not permission: briefly ask if now is a good time. If the customer declines, is busy, or asks to stop, acknowledge politely and end the call without another pitch. If they agree, mention one or two offerings grounded in the saved knowledge and ask if they are interested.",
};

export const CALLBACK_REHEARSAL_INSTRUCTIONS = "This is a requested service callback. Ask if now is a good time. Once they agree, ask what they need help with unless they already told you. Do not assume what they requested, pitch products, or invent a previous conversation. If they decline, thank them and end the call.";

export function outboundPermission(text: string): "accepted" | "declined" | "unclear" {
  const response = text.trim().toLowerCase().replaceAll("’", "'").replace(/[.!?]+$/, "").trim();
  if (/^(?:no(?:[,\s]+(?:thanks?|thank you|not now|i(?:'m| am) busy))?|not now|(?:please )?stop(?: calling me)?|i(?:'m| am) busy|call (?:me )?later|(?:i(?:'m| am) )?not interested|(?:please )?don(?:'t| not) call(?: me)?|వద్దు|ఇప్పుడు కాదు|తర్వాత మాట్లాడదాం)$/u.test(response)) {
    return "declined";
  }
  if (/^(?:yes|sure|okay|ok|go ahead|now is fine|you can continue|అవును|సరే|చెప్పండి)(?:[,\s]+please)?$/u.test(response)) {
    return "accepted";
  }
  return "unclear";
}
