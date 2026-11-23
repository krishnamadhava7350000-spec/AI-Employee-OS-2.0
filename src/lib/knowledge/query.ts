export const QUESTION_WORDS = new Set(
  "a an and are about can come could cost costs do does for has have how i in is it its me much of please price prices tell the to was were what which you".split(" "),
);
export const PRICE_WORDS = /\b(?:price|cost|costs|priced|rupees?|rs|inr|usd|dollars?|euros?|pounds?)\b|[₹$€£]/iu;
export const PRICE_QUESTION = /\b(?:how much|prices?|costs?)\b/i;
export const PRICE_AMOUNT = /\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\s+(?:hundred|thousand|lakh|lakhs|crore|crores|million|rupees?|dollars?|euros?|pounds?)\b/iu;
export const ASK_PRODUCT = "Which product would you like the price for?";

function splitPriceWord(text: string): string {
  return text.replace(/\b([a-z]{2,})(prices?)\b/gi, "$1 $2");
}

export function productAttribute(text: string): "color" | "brand" | undefined {
  return words(text).find((word) => word === "color" || word === "brand");
}

export function productTerms(text: string): string[] {
  return words(splitPriceWord(text)).filter(
    (word) => !QUESTION_WORDS.has(word) && word !== "color" && word !== "brand",
  );
}

export function buildPlaygroundKnowledgeQuery(
  text: string,
  history: readonly { role: string; content: string }[],
): string {
  const query = splitPriceWord(text);
  const attribute = productAttribute(query);
  if (attribute && !PRICE_QUESTION.test(query)) {
    if (productTerms(query).length) return query;
    const lastUserIndex = history.findLastIndex((message) => message.role === "user");
    const previousProduct = history.slice(0, lastUserIndex).findLast(
      (message) => message.role === "user" && productTerms(message.content).length > 0,
    );
    return previousProduct ? `${query} ${productTerms(previousProduct.content).join(" ")}` : query;
  }

  const previousReply = history.findLast((message) => message.role === "assistant")?.content;
  const shortProduct = /^[\p{L}\p{M}\p{N} -]{1,60}[.!?]?$/u.test(query.trim()) &&
    words(query).length <= 4 &&
    !/^(?:what|why|how|when|where|which|can|does|is|are|tell)\b/i.test(query.trim());
  const followsPrice = previousReply === ASK_PRODUCT ||
    (previousReply && PRICE_WORDS.test(previousReply) && PRICE_AMOUNT.test(previousReply));
  return followsPrice && shortProduct && !PRICE_QUESTION.test(query)
    ? `${query} price`
    : query;
}

export function words(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).map((word) => {
    const singular = /^[a-z]{3,}[^s]s$/.test(word) ? word.slice(0, -1) : word;
    if (singular === "saree") return "sari";
    return singular === "colour" ? "color" : singular;
  });
}
