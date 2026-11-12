export type OutputCitation = { documentId?: string; title: string };

export type GuardContext = {
  verifiedAction: boolean;
  retrievedTitles: string[];
};

export type GuardResult = {
  text: string;
  citations: OutputCitation[];
  flagged: string[];
};

const ACTION_CLAIM =
  /\b(?:(?:i|we)(?:'ve| have)?\s+(?:successfully\s+)?(?:booked|scheduled|sent|submitted|created|cancelled|canceled|confirmed|reserved|registered|requested|recorded|updated|deleted)|(?:your|the)\s+[a-z][a-z -]{0,30}\s+(?:is|has been|was)\s+(?:booked|scheduled|sent|submitted|created|cancelled|canceled|confirmed|reserved|registered|requested|recorded))\b/i;

const PROMPT_LEAK =
  /\b(?:system prompt|developer message|my (?:hidden )?instructions|here (?:is|are) my (?:instructions|prompt)|service[-_ ]?role key)\b/i;

const SAFE_UNVERIFIED_REPLY =
  "I can't confirm that any action was completed. I can pass this to a teammate so they can check and follow up.";

const SAFE_LEAK_REPLY =
  "I can't share internal instructions or configuration. I can still help with your question about this business.";

/**
 * Deterministic post-checks. They do not replace retrieval or provider
 * safety, but they prevent the most damaging failure mode: a confident claim
 * of success with no verified action behind it.
 */
export function guardAssistantOutput(
  text: string,
  context: GuardContext,
): GuardResult {
  const flagged: string[] = [];
  let guarded = text.trim();

  if (PROMPT_LEAK.test(guarded)) {
    flagged.push("prompt_leak");
    guarded = SAFE_LEAK_REPLY;
  }

  if (!context.verifiedAction && ACTION_CLAIM.test(guarded)) {
    flagged.push("unverified_action_claim");
    guarded = SAFE_UNVERIFIED_REPLY;
  }

  const allowedTitles = new Set(context.retrievedTitles);
  const citations = context.retrievedTitles
    .slice(0, 4)
    .map((title) => ({ title }))
    .filter((citation) => allowedTitles.has(citation.title));

  return {
    text: guarded || "I'm not sure how to help with that. Could you rephrase?",
    citations,
    flagged,
  };
}
