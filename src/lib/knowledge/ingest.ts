import "server-only";

import { randomUUID, createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAppError, AppError } from "@/lib/errors";
import { logger } from "@/lib/logging/logger";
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
): Promise<IngestResult | null> {
  const { data, error } = await supabase
    .from("knowledge_documents")
    .select("id, chunk_count, embedding_model")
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
    documentId: String(data.id),
    duplicate: true,
    chunkCount: Number(data.chunk_count ?? 0),
    embeddingModel: String(data.embedding_model ?? ""),
  };
}

export async function ingestKnowledge(
  input: IngestInput,
): Promise<IngestResult> {
  const { supabase, organizationId, title, text, sourceType, fileMeta } = input;
  const checksum = checksumText(text);

  const duplicate = await findDuplicate(supabase, organizationId, checksum);
  if (duplicate) return duplicate;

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

  const { data: document, error: documentError } = await supabase
    .from("knowledge_documents")
    .insert({
      organization_id: organizationId,
      title,
      source_type: sourceType,
      file_name: fileMeta?.fileName ?? null,
      mime_type: fileMeta?.mimeType ?? null,
      size_bytes: fileMeta?.sizeBytes ?? null,
      checksum,
      content: text,
      status: "processing",
    })
    .select("id")
    .single();

  if (documentError) {
    if (documentError.code === "23505") {
      const race = await findDuplicate(supabase, organizationId, checksum);
      if (race) return race;
    }
    throw new AppError("internal", "Failed to create knowledge document", {
      cause: documentError,
    });
  }

  const documentId = String(document.id);
  const requestId = randomUUID();

  try {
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
