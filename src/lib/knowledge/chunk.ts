import { normalizeText } from "@/lib/text";

export type TextChunk = {
  index: number;
  content: string;
  tokenCount: number;
};

export type ChunkOptions = {
  maxChars?: number;
  overlapChars?: number;
};

function splitLongSegment(segment: string, maxChars: number): string[] {
  if (segment.length <= maxChars) return [segment];

  const sentences = segment.split(/(?<=[.!?])\s+/);
  const parts: string[] = [];
  let current = "";

  const flush = () => {
    if (current.trim()) parts.push(current.trim());
    current = "";
  };

  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      flush();
      const words = sentence.split(/\s+/);
      let wordBuffer = "";
      for (const word of words) {
        if ((wordBuffer + " " + word).trim().length > maxChars) {
          if (wordBuffer.trim()) parts.push(wordBuffer.trim());
          wordBuffer = word;
        } else {
          wordBuffer = `${wordBuffer} ${word}`.trim();
        }
      }
      if (wordBuffer.trim()) parts.push(wordBuffer.trim());
      continue;
    }

    if ((current + " " + sentence).trim().length > maxChars) {
      flush();
      current = sentence;
    } else {
      current = `${current} ${sentence}`.trim();
    }
  }

  flush();
  return parts;
}

function overlapTail(chunk: string, overlapChars: number): string {
  if (overlapChars <= 0 || chunk.length <= overlapChars) return "";
  const tail = chunk.slice(-overlapChars);
  const firstSpace = tail.indexOf(" ");
  return (firstSpace === -1 ? tail : tail.slice(firstSpace + 1)).trim();
}

/**
 * Produces stable chunks no larger than `maxChars`. Paragraphs are preferred,
 * long paragraphs fall back to sentences then words, and consecutive chunks
 * share a short word-aligned tail to preserve context across boundaries.
 */
export function chunkText(
  input: string,
  options: ChunkOptions = {},
): TextChunk[] {
  const maxChars = Math.min(Math.max(options.maxChars ?? 1200, 200), 4000);
  const overlapChars = Math.min(
    Math.max(options.overlapChars ?? 180, 0),
    Math.floor(maxChars / 3),
  );

  const text = normalizeText(input);
  if (!text) return [];

  const paragraphs = text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .flatMap((paragraph) => splitLongSegment(paragraph, maxChars));

  const chunks: string[] = [];
  let current = "";

  for (const paragraph of paragraphs) {
    if (!current) {
      current = paragraph;
      continue;
    }

    if ((current + "\n\n" + paragraph).length <= maxChars) {
      current = `${current}\n\n${paragraph}`;
      continue;
    }

    chunks.push(current);
    const tail = overlapTail(current, overlapChars);
    const next = tail ? `${tail}\n\n${paragraph}` : paragraph;

    if (next.length <= maxChars) {
      current = next;
    } else {
      // The overlap itself would overflow: start clean rather than exceed the
      // hard limit.
      current = paragraph;
    }
  }

  if (current) chunks.push(current);

  const cleaned = chunks
    .map((content) => content.trim())
    .filter((content) => content.length >= 20);

  return cleaned.map((content, index) => ({
    index,
    content,
    tokenCount: Math.max(1, Math.ceil(content.length / 4)),
  }));
}
