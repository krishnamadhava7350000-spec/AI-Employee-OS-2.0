import "server-only";

import { recordProviderUsage, type UsageScope } from "@/lib/data/provider-usage";
import { AppError } from "@/lib/errors";
import { STORED_EMBEDDING_DIMENSIONS as EMBEDDING_DIMENSIONS } from "@/lib/env";
import { logger } from "@/lib/logging/logger";
import { getAiProvider } from "@/lib/providers";
import type { ProviderUsageSample } from "@/lib/providers/types";

export { EMBEDDING_DIMENSIONS };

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
  scope: UsageScope,
  kind: "knowledge_query" | "knowledge_indexing",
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

  const samples: ProviderUsageSample[] = [];
  try {
    const result = await provider.embed({ texts, requestId, onBatchUsage: (sample) => samples.push(sample) });
    assertVectors(result.vectors, texts.length);
    return { vectors: result.vectors, model: result.model };
  } finally {
    await recordProviderUsage(scope, requestId, kind, samples);
  }
}

/**
 * Query embeddings may fail without blocking a conversation: retrieval then
 * falls back to keyword ranking over the same tenant-scoped documents.
 */
export async function embedQuery(
  query: string,
  requestId: string,
  scope: UsageScope,
): Promise<{ vector: number[]; model: string } | null> {
  if (!query.trim()) return null;

  try {
    const batch = await embedTexts([query], requestId, scope, "knowledge_query");
    const vector = batch.vectors[0];
    if (!vector) return null;
    return { vector, model: batch.model };
  } catch (error) {
    logger.warn("knowledge.query_embedding_failed", { requestId, error });
    return null;
  }
}
