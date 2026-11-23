import type { AiProvider, ChatCompletionInput, ChatCompletionResult, EmbeddingResult } from "./types";

const DIMENSIONS = 1536;

function hash32(input: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Deterministic bag-of-tokens embedding for local development and tests.
 * It is not a semantic model: shared tokens raise similarity, which is enough
 * to exercise hybrid retrieval without a network call. Production must use a
 * real embedding provider; demo mode is never enabled silently in production.
 */
export function localEmbedding(text: string, dimensions = DIMENSIONS): number[] {
  const vector = new Array<number>(dimensions).fill(0);
  const tokens = text.toLowerCase().match(/[a-z0-9\u00c0-\u024f]+/g) ?? [];

  for (const token of tokens) {
    const index = hash32(token) % dimensions;
    const sign = hash32(`${token}#sign`) & 1 ? 1 : -1;
    vector[index] = (vector[index] ?? 0) + sign;
  }

  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm);

  if (norm === 0) {
    vector[0] = 1;
    return vector;
  }

  return vector.map((value) => value / norm);
}

const QUESTION_WORDS = new Set(
  "a an and are about can could cost costs do does for how i is it me much of please price prices tell the to was were what which you".split(" "),
);
const PRICE_WORDS = /\b(?:price|cost|costs|priced|rupees?|rs|inr|usd|dollars?|euros?|pounds?)\b|[₹$€£]/iu;
const PRICE_QUESTION = /\b(?:how much|prices?|costs?)\b/i;
const PRICE_AMOUNT = /\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\s+(?:hundred|thousand|lakh|lakhs|crore|crores|million|rupees?|dollars?|euros?|pounds?)\b/iu;
const ASK_PRODUCT = "Which product would you like the price for?";

export function normalizePriceQuestion(text: string, previousReply?: string): string {
  const query = text.replace(/\b([a-z]{2,})(prices?)\b/gi, "$1 $2");
  const shortProduct = /^[\p{L}\p{M}\p{N} -]{1,60}[.!?]?$/u.test(query.trim()) &&
    words(query).length <= 4 &&
    !/^(?:what|why|how|when|where|which|can|does|is|are|tell)\b/i.test(query.trim());
  const followsPrice = previousReply === ASK_PRODUCT ||
    (previousReply && PRICE_WORDS.test(previousReply) && PRICE_AMOUNT.test(previousReply));
  return followsPrice && shortProduct && !PRICE_QUESTION.test(query)
    ? `${query} price`
    : query;
}

function words(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).map((word) => {
    const singular = /^[a-z]{3,}[^s]s$/.test(word) ? word.slice(0, -1) : word;
    return singular === "saree" ? "sari" : singular;
  });
}

function findKnowledgeExcerpt(query: string, knowledge: ChatCompletionInput["knowledge"]): string | undefined {
  const terms = words(query).filter((word) => !QUESTION_WORDS.has(word));
  if (!terms.length) return;
  const asksPrice = PRICE_QUESTION.test(query);
  const matches = (excerpt: string) => {
    const found = new Set(words(excerpt));
    return terms.every((term) => found.has(term));
  };
  const hasPrice = (excerpt: string) => PRICE_AMOUNT.test(excerpt) && PRICE_WORDS.test(excerpt);
  for (const entry of knowledge ?? []) {
    for (const sentence of entry.content.split(/\n+|(?<=[.!?])\s+/u)) {
      const excerpt = sentence.trim();
      if (!matches(excerpt)) continue;
      if (!asksPrice) return excerpt;

      const priceClauses = excerpt.split(/,\s+(?:and\s+)?|\s*;\s*|\s+and\s+/iu)
        .map((clause) => clause.trim())
        .filter(hasPrice);
      const matched = priceClauses.filter(matches);
      if (matched.length) return matched.join("; ");
      // When a question names several products, keep their saved statements together.
      if (/\band\b/i.test(query) && matches(priceClauses.join(" "))) return priceClauses.join("; ");
    }
  }
}

export function createLocalProvider(): AiProvider {
  return {
    id: "local-demo",
    label: "Local demo provider",
    capabilities: ["text-generation", "embeddings"],
    model: "local-demo",
    embeddingModel: "local-hash-v1",

    async generateChat(input): Promise<ChatCompletionResult> {
      const lastUser = [...input.messages]
        .reverse()
        .find((message) => message.role === "user");
      const text = lastUser?.content ?? "";
      const wantsHuman = /\b(human|person|agent|handoff|call me|speak to someone)\b/i.test(
        text,
      );

      if (
        wantsHuman &&
        input.tools?.some((tool) => tool.name === "request_human_handoff")
      ) {
        return {
          text: "",
          toolCalls: [
            {
              id: "local_handoff_1",
              name: "request_human_handoff",
              arguments: JSON.stringify({
                reason: `Customer asked to speak with a person: ${text
                  .replace(/\s+/g, " ")
                  .slice(0, 180)}`,
              }),
            },
          ],
          finishReason: "tool_calls",
          providerId: "local-demo",
          model: "local-demo",
        };
      }

      const lastAssistant = input.messages.findLast((message) => message.role === "assistant");
      let reply =
        "This workspace is running in local demo mode, so no external model was called. " +
        "The governed handoff flow still works: ask to speak to a person and I will request your confirmation before recording it.";
      if (/^\s*(hi|hello|hey)[.!?\s]*$/i.test(text)) {
        reply = "Hi! How can I help you today?";
      } else if (
        /\bhow are you\b/i.test(lastAssistant?.content ?? "") &&
        /^\s*(?:(?:i'm|i’m|i am)\s+)?(?:fine|good|well|okay|doing well)(?:[, ]+thank(?:s| you))?[.!\s]*$/i.test(text)
      ) {
        reply = "Glad to hear it. What can I help you with next?";
      } else if (input.channel === "internal" && /\btest (?:the )?interruption\b/i.test(text)) {
        reply = "Here is a longer reply for the interruption test. " +
          "Imagine we are planning a visit to a quiet garden. " +
          "First we would choose a path, then stop beside the pond and look for birds. " +
          "You can start speaking anywhere in this reply to switch back to your microphone.";
      } else if (input.channel === "internal" && text.trim()) {
        const query = normalizePriceQuestion(text, lastAssistant?.content);
        const excerpt = findKnowledgeExcerpt(query, input.knowledge);
        if (PRICE_QUESTION.test(query)) {
          if (words(query).every((word) => QUESTION_WORDS.has(word))) {
            reply = ASK_PRODUCT;
          } else if (excerpt) {
            const sentence = excerpt.replace(/^\p{L}/u, (letter) => letter.toUpperCase());
            reply = /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
          } else {
            reply = "I don’t have a saved price for that product. I can put you in touch with a teammate if you’d like.";
          }
        } else {
          reply = excerpt
            ? `From the saved knowledge: ${excerpt}`
            : "I couldn't find a matching answer in the saved knowledge. Could you give me the exact product name or ask to speak with a teammate?";
        }
      }

      return {
        text: reply,
        toolCalls: [],
        finishReason: "stop",
        providerId: "local-demo",
        model: "local-demo",
      };
    },

    async embed(input): Promise<EmbeddingResult> {
      return {
        vectors: input.texts.map((text) => localEmbedding(text)),
        providerId: "local-demo",
        model: "local-hash-v1",
      };
    },
  };
}
