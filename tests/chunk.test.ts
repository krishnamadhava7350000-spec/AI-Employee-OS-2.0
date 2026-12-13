import { describe, expect, it } from "vitest";
import { chunkText } from "@/lib/knowledge/chunk";
import { normalizeText } from "@/lib/text";

describe("text normalization", () => {
  it("normalizes CRLF, control characters and excess blank lines", () => {
    expect(normalizeText("a\r\n\r\n\r\nb\u0000")).toBe("a\n\nb");
  });
});

describe("chunking", () => {
  it("returns no chunks for empty or too-short text", () => {
    expect(chunkText("")).toHaveLength(0);
    expect(chunkText("too short")).toHaveLength(0);
  });

  it("keeps every chunk under the configured limit", () => {
    const paragraph =
      "The refund policy allows returns within thirty days when the customer has a receipt. ";
    const text = Array.from({ length: 40 }, (_, index) =>
      `Section ${index + 1}. ${paragraph}`,
    ).join("\n\n");

    const chunks = chunkText(text, { maxChars: 500, overlapChars: 80 });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.content.length <= 500)).toBe(true);
    expect(chunks.map((chunk) => chunk.index)).toEqual(
      chunks.map((_, index) => index),
    );
    expect(chunks.every((chunk) => chunk.tokenCount > 0)).toBe(true);
  });

  it("splits a long paragraph into bounded chunks", () => {
    const long = Array.from(
      { length: 400 },
      (_, index) => `word${index}`,
    ).join(" ");
    const chunks = chunkText(long, { maxChars: 400, overlapChars: 60 });
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((chunk) => chunk.content.length <= 400)).toBe(true);
  });

  it("keeps uninterrupted Unicode and identifiers intact, including a short trailing fragment", () => {
    for (const text of ["営業時刻".repeat(4001), "𩸽".repeat(6223), "sku".repeat(4101)]) {
      const chunks = chunkText(text, { maxChars: 301, overlapChars: 0 });
      expect(chunks.every(({ content }) => content.length <= 301 && content.isWellFormed())).toBe(true);
      expect(chunks.map(({ content }) => content).join("")).toBe(text);
    }
  });

  it("preserves context with overlap between adjacent chunks", () => {
    const text = [
      "Our studio is open Monday to Friday from nine in the morning until five in the afternoon.",
      "We are closed on public holidays and during the winter break.",
      "Bookings can be moved once without a fee when made at least a day in advance.",
      "Refunds are available within thirty days of purchase when a receipt is provided.",
      "Parking is available behind the building for customers during their appointment.",
    ].join("\n\n");

    const chunks = chunkText(text, { maxChars: 220, overlapChars: 60 });
    expect(chunks.length).toBeGreaterThan(1);

    for (let index = 1; index < chunks.length; index += 1) {
      const previous = chunks[index - 1]?.content ?? "";
      const current = chunks[index]?.content ?? "";
      const tail = previous.slice(-60);
      expect(
        current.startsWith(tail.trim().split(" ").slice(1).join(" ")) ||
          current.includes(tail.trim().split(" ")[0] ?? ""),
      ).toBe(true);
    }
  });
});
