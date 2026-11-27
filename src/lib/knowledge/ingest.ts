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
  if (duplicate?.status === "ready") return duplicate.result;
  if (duplicate?.status === "processing") throw indexingConflict();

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

  await getAiProvider().verifyEmbeddingSpend?.();

  const documents = supabase.from("knowledge_documents");
  const claim = duplicate
    ? documents.update({ status: "processing", error_message: null })
      .eq("id", duplicate.result.documentId).eq("organization_id", organizationId).eq("status", "failed")
    : documents.insert({
      organization_id: organizationId,
      title,
      source_type: sourceType,
      file_name: fileMeta?.fileName ?? null,
      mime_type: fileMeta?.mimeType ?? null,
      size_bytes: fileMeta?.sizeBytes ?? null,
      checksum,
      content: text,
      status: "processing",
    });
  const { data: document, error: documentError } = await claim.select("id").maybeSingle();

  if (documentError && documentError.code !== "23505") {
    throw new AppError("internal", "Failed to create knowledge document", {
      cause: documentError,
    });
  }
  if (!document) {
    const race = await findDuplicate(supabase, organizationId, checksum);
    if (race?.status === "ready") return race.result;
    throw indexingConflict();
  }

  const documentId = String(document.id);
  const requestId = randomUUID();

  try {
    if (duplicate) {
      const { error } = await supabase.from("knowledge_chunks").delete()
        .eq("document_id", documentId).eq("organization_id", organizationId);
      if (error) throw new AppError("internal", "Failed to clear incomplete knowledge chunks", { cause: error });
    }
    const embedding = await embedTexts(
      chunks.map((chunk) => chunk.content),
      requestId,
      { organizationId },
      "knowledge_indexing",
    );

    for (let offset = 0; offset < chunks.length; offset += 40) {
      const batch = chunks.slice(offset, offset + 40);
      const { error } = await supabase.from("knowledge_chunks").insert(
        batch.map((chunk) => ({
          organization_id: organizationId,
          document_id: documentId,
          chunk_index: chunk.index,
          content: chunk.content,
          token_count: chunk.tokenCount,
          embedding: JSON.stringify(embedding.vectors[chunk.index]),
          embedding_model: embedding.model,
        })),
      );

      if (error) {
        throw new AppError("internal", "Failed to store knowledge chunks", {
          cause: error,
        });
      }
    }

    const { data: updated, error: updateError } = await supabase
      .from("knowledge_documents")
      .update({
        status: "ready",
        chunk_count: chunks.length,
        embedding_model: embedding.model,
        error_message: null,
      })
      .eq("id", documentId)
      .eq("organization_id", organizationId)
      .select("id")
      .maybeSingle();

    if (updateError || !updated) {
      throw new AppError("internal", "Failed to finalize knowledge document", {
        cause: updateError ?? new Error("No row updated"),
      });
    }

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
    await supabase
      .from("knowledge_chunks")
      .delete()
      .eq("document_id", documentId)
      .eq("organization_id", organizationId);

    const safeMessage = isAppError(error)
      ? error.publicMessage
      : "Knowledge ingestion failed.";

    await supabase
      .from("knowledge_documents")
      .update({ status: "failed", error_message: safeMessage })
      .eq("id", documentId)
      .eq("organization_id", organizationId);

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
