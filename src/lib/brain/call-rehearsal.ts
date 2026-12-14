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

export const INCOMING_CALL_INSTRUCTIONS = "The customer called the business. Listen for what they need and answer using the saved knowledge. Ask one focused question if their request is unclear. Do not pitch unrelated offerings.";

function normalizeSpeech(text: string): string {
  return text.trim().toLowerCase().replaceAll("’", "'").replace(/[.!?…。]+$/u, "").trim();
}

const agreement = "yes|yeah|yep|sure|okay|ok|go ahead|now is fine|you can continue|of course|అవును|సరే|చెప్పండి";
const plainAgreement = new RegExp(`^(?:${agreement})(?:[,\\s]+please)?$`, "u");
const startsWithAgreement = new RegExp(`^(?:${agreement})(?=[,\\s])`, "u");
const refusal = /^(?:no(?:[,\s]+(?:thanks?|thank you|not now|i(?:'m| am) busy))?|not now|(?:please )?stop(?: calling me)?|i(?:'m| am) busy|call (?:me )?later|(?:i(?:'m| am) )?not interested|(?:please )?don(?:'t| not) call(?: me)?|వద్దు|ఇప్పుడు కాదు|తర్వాత మాట్లాడదాం)(?:[,.!]|$)/u;

export function isPlainCallAgreement(text: string): boolean {
  return plainAgreement.test(normalizeSpeech(text));
}

export function outboundPermission(text: string): "accepted" | "declined" | "unclear" {
  const response = normalizeSpeech(text);
  if (refusal.test(response)) return "declined";
  if (plainAgreement.test(response) || startsWithAgreement.test(response)) {
    const remainder = response.replace(startsWithAgreement, "").replace(/^[\s,]+/u, "");
    return /^(?:but\s+)?(?:no\b|not now\b|(?:i(?:'m| am) )?(?:busy|not interested)\b|call (?:me )?later\b|don't call\b|ఇప్పుడు కాదు|వద్దు)/u.test(remainder)
      ? "declined" : "accepted";
  }
  return "unclear";
}

const courtesyWord = "(?:okay|ok|alright|all right|sure|thanks|thank you|yes|yeah)";
const closingPhrase = "(?:goodbye|good bye|bye(?:[ ,]+bye)?|have a (?:nice|good|great|wonderful) (?:day|time)|talk to you (?:later|soon)|(?:that's|that is) all|ధన్యవాదాలు[,\\s]+వీడ్కోలు|వీడ్కోలు)";
// Callers often lead with courtesy words: "okay, thanks, bye". Allow any number of
// them before and after the closing phrase so a natural goodbye still ends the call.
const callerSeparator = "[,.!\\s]+";
const callerClosing = new RegExp(
  "^(?:" + courtesyWord + callerSeparator + ")*" + closingPhrase +
  "(?:" + callerSeparator + courtesyWord + ")*(?:" + callerSeparator + closingPhrase + ")*[.!\\s]*$",
  "u",
);

export function callerWantsToEnd(text: string, outbound: boolean): boolean {
  const response = normalizeSpeech(text);
  if (callerClosing.test(response) ||
      /^(?:please )?(?:end|stop) (?:this |the )?call(?: please)?$/u.test(response)) return true;
  return outbound && /^(?:no[,\s]+(?:thanks|thank you)|not interested|i(?:'m| am) busy(?: now)?|not now|call (?:me )?later|(?:please )?stop(?: calling me)?|(?:please )?don(?:'t| not) call(?: me)?|వద్దు|ఇప్పుడు కాదు|తర్వాత మాట్లాడదాం)$/u.test(response);
}

export function callTextKey(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}

export function stripUnrequestedSignOff(text: string): string {
  const signOff = /^(?:(?:thanks?(?: for (?:calling|your time))?|thank you(?: for (?:calling|your time))?)[,\s]+)?(?:have a (?:good|nice|great|wonderful) (?:day|time)|talk to you (?:later|soon)|goodbye|bye(?: bye)?)(?:,\s*(?:talk to you(?: later| soon)?|goodbye))?[.!?\s]*$/iu;
  let remaining = text.trim();
  for (let index = 0; index < 3; index++) {
    const last = remaining.match(/[^.!?\n]+[.!?]*\s*$/u);
    if (!last || !signOff.test(last[0].trim())) break;
    remaining = remaining.slice(0, last.index).trimEnd();
  }
  return remaining;
}

export function leadOpening(employee: string, organization: string, lead: { name: string; course: string }) {
  const name = lead.name.trim(), course = lead.course.trim();
  if (name.length > 80 || course.length > 100 ||
      (name && !/^[\p{L}\p{M} .’'-]+$/u.test(name)) ||
      (course && !/^[\p{L}\p{M}\p{N} .+#&()’'-]+$/u.test(course))) {
    throw Error("Check the name and course. Use a short, fictional example.");
  }
  const hello = name ? "Hello " + name : "Hello";
  const subject = course ? "about the " + course + " course" : "to tell you about our courses";
  return `${hello}, I’m ${employee}, the AI assistant from ${organization}. I’m calling ${subject}. Is now a good time for a quick introduction?`;
}
