import { normalizeText } from "@/lib/text";

const MAX_FACT_LENGTH = 1000;
const MAX_FACTS_COUNT = 500;
const MAX_TOTAL_CHARS = 30_000;

function splitOverlongLine(line: string): string[] {
  const parts: string[] = [];
  let remaining = line.trim();
  while (Array.from(remaining).length > MAX_FACT_LENGTH) {
    const codePoints = Array.from(remaining);
    let cut = MAX_FACT_LENGTH;
    while (cut > 200 && !/\s/.test(codePoints[cut - 1] ?? "")) {
      cut -= 1;
    }
    if (cut <= 200) cut = MAX_FACT_LENGTH;
    const chunk = codePoints.slice(0, cut).join("").trim();
    if (chunk) parts.push(chunk);
    remaining = codePoints.slice(cut).join("").trim();
  }
  if (remaining) parts.push(remaining);
  return parts;
}

/**
 * Splits extracted PDF or document text into reviewable single-fact lines bounded
 * to the fact-library limits (1..1000 chars each, max 500 items, max 30,000 chars).
 */
export function extractFactCandidates(rawText: string): {
  facts: string[];
  truncated: boolean;
} {
  const normalized = normalizeText(rawText);
  if (!normalized) return { facts: [], truncated: false };

  const rawLines = normalized
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .map((line) => line.replace(/^[-*•\u2022]\s+/, "").replace(/\s+/g, " ").trim())
    .filter((line) => line.length >= 4);

  const boundedLines = rawLines.flatMap(splitOverlongLine);

  const facts: string[] = [];
  const seen = new Set<string>();
  let totalChars = 0;
  let truncated = false;

  for (const line of boundedLines) {
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    const len = Array.from(line).length;
    if (facts.length >= MAX_FACTS_COUNT || totalChars + len > MAX_TOTAL_CHARS) {
      truncated = true;
      break;
    }
    seen.add(key);
    facts.push(line);
    totalChars += len;
  }

  return { facts, truncated };
}
