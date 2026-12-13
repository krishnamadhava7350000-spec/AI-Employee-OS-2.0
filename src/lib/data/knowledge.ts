import "server-only";
import { readInventory } from "./pages";

import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/errors";

export type KnowledgeStatus = "processing" | "ready" | "failed";

export type KnowledgeDocumentRecord = {
  id: string;
  title: string;
  sourceType: "text" | "upload";
  fileName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  status: KnowledgeStatus;
  errorMessage: string | null;
  embeddingModel: string | null;
  chunkCount: number;
  createdAt: string;
};

export type KnowledgeMatch = {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  content: string;
  similarity: number;
};

type DocumentRow = {
  id: string;
  title: string;
  source_type: string;
  file_name: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  status: string;
  error_message: string | null;
  embedding_model: string | null;
  chunk_count: number;
  created_at: string;
};

const DOCUMENT_COLUMNS =
  "id, title, source_type, file_name, mime_type, size_bytes, status, error_message, embedding_model, chunk_count, created_at";

function mapDocument(row: DocumentRow): KnowledgeDocumentRecord {
  return {
    id: row.id,
    title: row.title,
    sourceType: row.source_type as "text" | "upload",
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    status: row.status as KnowledgeStatus,
    errorMessage: row.error_message,
    embeddingModel: row.embedding_model,
    chunkCount: row.chunk_count,
    createdAt: row.created_at,
  };
}

function dbError(message: string, error: unknown): AppError {
  return new AppError("internal", message, { cause: error });
}

type MatchRow = {
  chunk_id: string;
  document_id: string;
  document_title: string;
  content: string;
  similarity: number | string;
};

function mapMatches(rows: MatchRow[] | null): KnowledgeMatch[] {
  return (rows ?? []).map((row) => ({
    chunkId: row.chunk_id,
    documentId: row.document_id,
    documentTitle: row.document_title,
    content: row.content,
    similarity: Number(row.similarity ?? 0),
  }));
}

export async function listKnowledgeDocumentsPage(
  supabase: SupabaseClient, organizationId: string, page?: number,
) {
  const result = await readInventory(
    (from, to) => supabase.from("knowledge_documents").select(DOCUMENT_COLUMNS, { count: "exact" })
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false }).order("id").range(from, to),
    (error) => dbError("Failed to load knowledge documents", error), page,
  );
  return { rows: (result.rows as unknown as DocumentRow[]).map(mapDocument), total: result.total };
}

export async function listKnowledgeDocuments(
  supabase: SupabaseClient, organizationId: string,
): Promise<KnowledgeDocumentRecord[]> {
  return (await listKnowledgeDocumentsPage(supabase, organizationId)).rows;
}

export async function getKnowledgeDocument(
  supabase: SupabaseClient,
  organizationId: string,
  documentId: string,
): Promise<KnowledgeDocumentRecord | null> {
  const { data, error } = await supabase
    .from("knowledge_documents")
    .select(DOCUMENT_COLUMNS)
    .eq("organization_id", organizationId)
    .eq("id", documentId)
    .maybeSingle();

  if (error) throw dbError("Failed to load knowledge document", error);
  return data ? mapDocument(data as unknown as DocumentRow) : null;
}

export async function deleteKnowledgeDocument(
  supabase: SupabaseClient,
  organizationId: string,
  documentId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("knowledge_documents")
    .delete()
    .eq("organization_id", organizationId)
    .eq("id", documentId)
    .select("id")
    .maybeSingle();

  if (error) throw dbError("Failed to delete knowledge document", error);
  if (!data?.id) {
    throw new AppError("not_found", "Knowledge document not found");
  }
}

export async function countKnowledgeDocuments(
  supabase: SupabaseClient,
  organizationId: string,
): Promise<{ total: number; ready: number; failed: number }> {
  const [total, ready, failed] = await Promise.all([
    supabase
      .from("knowledge_documents")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId),
    supabase
      .from("knowledge_documents")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("status", "ready"),
    supabase
      .from("knowledge_documents")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("status", "failed"),
  ]);

  if (total.error || ready.error || failed.error) {
    throw dbError("Failed to count knowledge documents", {
      total: total.error,
      ready: ready.error,
      failed: failed.error,
    });
  }

  return {
    total: total.count ?? 0,
    ready: ready.count ?? 0,
    failed: failed.count ?? 0,
  };
}

export async function searchEmployeeKnowledge(
  supabase: SupabaseClient,
  employeeId: string,
  embedding: { vector: number[]; model: string } | null,
  query: string,
  limit = 6,
): Promise<KnowledgeMatch[]> {
  const { data, error } = await supabase.rpc("match_employee_knowledge", {
    p_employee_id: employeeId,
    p_embedding: embedding ? JSON.stringify(embedding.vector) : null,
    p_embedding_model: embedding?.model ?? null,
    p_query: query,
    p_limit: limit,
  });

  if (error) throw dbError("Failed to search employee knowledge", error);
  return mapMatches(data as MatchRow[] | null);
}

export async function searchEmployeeKnowledgeService(
  supabase: SupabaseClient,
  employeeId: string,
  embedding: { vector: number[]; model: string } | null,
  query: string,
  limit = 6,
): Promise<KnowledgeMatch[]> {
  const { data, error } = await supabase.rpc(
    "match_employee_knowledge_service",
    {
      p_employee_id: employeeId,
      p_embedding: embedding ? JSON.stringify(embedding.vector) : null,
      p_embedding_model: embedding?.model ?? null,
      p_query: query,
      p_limit: limit,
    },
  );

  if (error) throw dbError("Failed to search employee knowledge", error);
  return mapMatches(data as MatchRow[] | null);
}

export async function searchPublicEmployeeKnowledge(
  supabase: SupabaseClient,
  publicId: string,
  embedding: { vector: number[]; model: string } | null,
  query: string,
  limit = 6,
): Promise<KnowledgeMatch[]> {
  const { data, error } = await supabase.rpc(
    "match_public_employee_knowledge",
    {
      p_public_id: publicId,
      p_embedding: embedding ? JSON.stringify(embedding.vector) : null,
      p_embedding_model: embedding?.model ?? null,
      p_query: query,
      p_limit: limit,
    },
  );

  if (error) throw dbError("Failed to search public knowledge", error);
  return mapMatches(data as MatchRow[] | null);
}
