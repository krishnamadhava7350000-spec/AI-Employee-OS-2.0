import "server-only";

import { randomUUID, createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAppError, AppError } from "@/lib/errors";
import { logger } from "@/lib/logging/logger";
import { getAiProvider } from "@/lib/providers";
import { MAX_CHUNKS } from "@/lib/validation/knowledge";
import { chunkText } from "./chunk";
import { embedTexts } from "./embed";

export function checksumText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export type IngestInput = {
  supabase: SupabaseClient;
  organizationId: string;
  title: string;
  text: string;
  sourceType: "text" | "upload";
  fileMeta?: {
    fileName: string;
    mimeType: string;
    sizeBytes: number;
  };
};

export type IngestResult = {
  documentId: string;
  duplicate: boolean;
  chunkCount: number;
  embeddingModel: string;
};

async function findDuplicate(
  supabase: SupabaseClient,
  organizationId: string,
  checksum: string,
): Promise<{ status: string; result: IngestResult } | null> {
  const { data, error } = await supabase
    .from("knowledge_documents")
    .select("id, status, chunk_count, embedding_model")
    .eq("organization_id", organizationId)
    .eq("checksum", checksum)
    .maybeSingle();

  if (error) {
    throw new AppError("internal", "Failed to check for duplicate document", {
      cause: error,
    });
  }
  if (!data) return null;

  return {
    status: String(data.status),
    result: {
      documentId: String(data.id),
      duplicate: true,
      chunkCount: Number(data.chunk_count ?? 0),
      embeddingModel: String(data.embedding_model ?? ""),
    },
  };
}

function indexingConflict() {
  return new AppError("conflict", "Knowledge indexing already in progress", {
    publicMessage: "This document is already being indexed. Try again when that finishes.",
  });
}

export async function ingestKnowledge(
  input: IngestInput,
): Promise<IngestResult> {
  const { supabase, organizationId, title, text, sourceType, fileMeta } = input;
  const checksum = checksumText(text);

  const duplicate = await findDuplicate(supabase, organizationId, checksum);
  const provider = getAiProvider();
  const model = provider.embeddingModel;
  if (!model) throw new AppError("configuration", "Embedding model is not configured");
  if (duplicate?.status === "ready" && duplicate.result.embeddingModel === model) return duplicate.result;

  const chunks = chunkText(text);
  if (chunks.length === 0) {
    throw new AppError("validation", "Knowledge has no usable chunks", {
      publicMessage: "The document has no usable text after normalization.",
    });
  }
  if (chunks.length > MAX_CHUNKS) {
    throw new AppError("validation", "Knowledge has too many chunks", {
      publicMessage: "Split this document into smaller files and upload again.",
    });
  }

  await provider.verifyEmbeddingSpend?.();

  const requestId = randomUUID();
  const { data: claim, error: claimError } = await supabase.rpc("claim_knowledge_index", {
    p_org: organizationId, p_title: title, p_source: sourceType, p_file: fileMeta ?? {},
    p_checksum: checksum, p_content: text, p_model: model, p_run: requestId,
  });
  if (claimError || !claim) throw new AppError("internal", "Failed to claim indexing", { cause: claimError });
  if (claim.state === "duplicate") {
    return { documentId: claim.id, duplicate: true, chunkCount: claim.count, embeddingModel: claim.model };
  }
  if (claim.state !== "claimed") throw indexingConflict();

  const documentId = String(claim.id);
  const fence = { p_org: organizationId, p_doc: documentId, p_run: requestId };
  try {
    const embedding = await embedTexts(
      chunks.map((chunk) => chunk.content),
      requestId,
      { organizationId },
      "knowledge_indexing",
    );

    for (let offset = 0; offset < chunks.length; offset += 40) {
      const batch = chunks.slice(offset, offset + 40);
      const { data, error } = await supabase.rpc("stage_knowledge_batch", {
        ...fence, p_first: offset,
        p_items: batch.map((chunk) => ({
          content: chunk.content, token_count: chunk.tokenCount,
          embedding: JSON.stringify(embedding.vectors[chunk.index]),
        })),
      });
      if (error) throw new AppError("internal", "Failed to stage knowledge chunks", { cause: error });
      if (!data) throw indexingConflict();
    }
    const { data: published, error } = await supabase.rpc("finish_knowledge_index", {
      ...fence, p_count: chunks.length, p_model: embedding.model,
    });
    if (error) throw new AppError("internal", "Failed to publish knowledge chunks", { cause: error });
    if (!published) throw indexingConflict();

    logger.info("knowledge.ingested", {
      organizationId,
      documentId,
      chunkCount: chunks.length,
      embeddingModel: embedding.model,
    });

    return {
      documentId,
      duplicate: false,
      chunkCount: chunks.length,
      embeddingModel: embedding.model,
    };
  } catch (error) {
    const safeMessage = isAppError(error) ? error.publicMessage : "Knowledge ingestion failed.";
    await supabase.rpc("abort_knowledge_index", { ...fence, p_message: safeMessage });

    logger.error("knowledge.ingest_failed", {
      organizationId,
      documentId,
      requestId,
      error,
    });

    throw isAppError(error)
      ? error
      : new AppError("internal", "Knowledge ingestion failed", {
          cause: error,
        });
  }
}
