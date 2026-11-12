import "server-only";

import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logging/logger";
import { getAiProvider } from "@/lib/providers";

export const EMBEDDING_DIMENSIONS = 1536;

export type EmbeddingBatch = {
  vectors: number[][];
  model: string;
};

function assertVectors(vectors: number[][], expected: number): void {
  if (vectors.length !== expected) {
    throw new AppError("provider_unavailable", "Embedding count mismatch", {
      publicMessage: "The embedding provider returned an incomplete response.",
    });
  }

  for (const vector of vectors) {
    if (
      vector.length !== EMBEDDING_DIMENSIONS ||
      vector.some((value) => !Number.isFinite(value))
    ) {
      throw new AppError("provider_unavailable", "Invalid embedding vector", {
        publicMessage:
          "The embedding model does not match the stored vector dimensions.",
      });
    }
  }
}

export async function embedTexts(
  texts: string[],
  requestId: string,
): Promise<EmbeddingBatch> {
  const provider = getAiProvider();
  if (!provider.embed) {
    throw new AppError(
      "provider_unavailable",
      `Provider ${provider.id} does not support embeddings`,
      {
        publicMessage:
          "The configured AI provider does not support embeddings, so knowledge cannot be indexed.",
      },
    );
  }

  const result = await provider.embed({ texts, requestId });
  assertVectors(result.vectors, texts.length);
  return { vectors: result.vectors, model: result.model };
}

/**
 * Query embeddings may fail without blocking a conversation: retrieval then
 * falls back to keyword ranking over the same tenant-scoped documents.
 */
export async function embedQuery(
  query: string,
  requestId: string,
): Promise<{ vector: number[]; model: string } | null> {
  if (!query.trim()) return null;

  try {
    const batch = await embedTexts([query], requestId);
    const vector = batch.vectors[0];
    if (!vector) return null;
    return { vector, model: batch.model };
  } catch (error) {
    logger.warn("knowledge.query_embedding_failed", { requestId, error });
    return null;
  }
}
