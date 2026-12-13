export type OutputCitation = { documentId?: string; chunkId?: string; title: string };

export type GuardContext = {
  verifiedAction: boolean;
  excerpts?: (OutputCitation & { content: string })[];
  knowledgeGap?: boolean;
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
  const excerpts = context.excerpts ?? [];
  const supported = new Set<number>();
  const normalize = (value: string) => value.toLocaleLowerCase().replace(/\s+/gu, " ").trim();
  // Provider annotations refer only to the numbered passages in this prompt.
  let guarded = text.replace(/\[\[K(\d+)\|([^\]\n]*)\]\]/gu, (_marker, number: string, quote: string) => {
    const index = Number(number) - 1;
    const evidence = normalize(quote);
    if (evidence.length >= 8 && excerpts[index] && normalize(excerpts[index].content).includes(evidence)) {
      supported.add(index);
    }
    return "";
  }).replace(/ +([.,!?])/gu, "$1").trim();

  if (PROMPT_LEAK.test(guarded)) {
    flagged.push("prompt_leak");
    guarded = SAFE_LEAK_REPLY;
  }

  if (!context.verifiedAction && ACTION_CLAIM.test(guarded)) {
    flagged.push("unverified_action_claim");
    guarded = SAFE_UNVERIFIED_REPLY;
  }

  const citations: OutputCitation[] = [];
  if (guarded && !context.knowledgeGap && !flagged.length) {
    // Extractive providers can return the passage itself without annotations.
    const answer = normalize(guarded).replace(/[.!?]+$/u, "");
    for (const [index, excerpt] of excerpts.entries()) {
      if (answer.length >= 12 && normalize(excerpt.content).includes(answer)) supported.add(index);
    }
    for (const index of supported) {
      const { title, documentId, chunkId } = excerpts[index]!;
      citations.push({ title, documentId, chunkId });
      if (citations.length === 4) break;
    }
  }

  return {
    text: guarded || "I'm not sure how to help with that. Could you rephrase?",
    citations,
    flagged,
  };
}
