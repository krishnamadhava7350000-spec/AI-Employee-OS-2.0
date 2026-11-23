"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { deleteKnowledgeDocument } from "@/lib/data/knowledge";
import { isAppError } from "@/lib/errors";
import { extractUpload, type ExtractedUpload } from "@/lib/knowledge/extract";
import { ingestKnowledge, type IngestResult } from "@/lib/knowledge/ingest";
import { logger } from "@/lib/logging/logger";
import {
  knowledgeTextSchema,
  knowledgeTitleSchema,
} from "@/lib/validation/knowledge";

function field(formData: FormData, key: string, fallback = ""): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : fallback;
}

function fail(message: string): never {
  redirect(`/knowledge?error=${encodeURIComponent(message.slice(0, 220))}`);
}

export async function createTextKnowledgeAction(
  formData: FormData,
): Promise<void> {
  const context = await requireOrganizationContext();
  if (!canManageOrganization(context.role)) {
    fail("Only owners and admins can add knowledge.");
  }

  const parsed = knowledgeTextSchema.safeParse({
    title: field(formData, "title"),
    content: field(formData, "content"),
  });
  if (!parsed.success) {
    fail(parsed.error.issues[0]?.message ?? "Check the knowledge form.");
  }

  let result: IngestResult;
  try {
    result = await ingestKnowledge({
      supabase: context.supabase,
      organizationId: context.activeOrganization.id,
      title: parsed.data.title,
      text: parsed.data.content,
      sourceType: "text",
    });

  } catch (error) {
    logger.error("knowledge.text_ingest_failed", {
      userId: context.user.id,
      organizationId: context.activeOrganization.id,
      error,
    });
    fail(
      isAppError(error)
        ? error.publicMessage
        : "The knowledge could not be indexed.",
    );
  }
  logger.info("knowledge.text_ingested", {
    userId: context.user.id,
    organizationId: context.activeOrganization.id,
    documentId: result.documentId,
    duplicate: result.duplicate,
    chunkCount: result.chunkCount,
  });

  revalidatePath("/knowledge");
  revalidatePath("/dashboard");
  redirect(`/knowledge?saved=${result.duplicate ? "duplicate" : "1"}`);
}

export async function uploadKnowledgeAction(
  formData: FormData,
): Promise<void> {
  const context = await requireOrganizationContext();
  if (!canManageOrganization(context.role)) {
    fail("Only owners and admins can add knowledge.");
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    fail("Choose a file to upload.");
  }

  const derivedTitle = file.name.replace(/\.[^.]+$/, "").slice(0, 160);
  const title = field(formData, "title").trim() || derivedTitle;
  const titleParsed = knowledgeTitleSchema.safeParse(
    title.length >= 2 ? title : "Uploaded document",
  );
  if (!titleParsed.success) {
    fail(titleParsed.error.issues[0]?.message ?? "Invalid document title.");
  }

  let extracted: ExtractedUpload;
  try {
    extracted = await extractUpload(file);
  } catch (error) {
    fail(
      isAppError(error)
        ? error.publicMessage
        : "The file could not be read as text.",
    );
  }

  let result: IngestResult;
  try {
    result = await ingestKnowledge({
      supabase: context.supabase,
      organizationId: context.activeOrganization.id,
      title: titleParsed.data,
      text: extracted.text,
      sourceType: "upload",
      fileMeta: {
        fileName: extracted.fileName,
        mimeType: extracted.mimeType,
        sizeBytes: extracted.sizeBytes,
      },
    });

  } catch (error) {
    logger.error("knowledge.upload_ingest_failed", {
      userId: context.user.id,
      organizationId: context.activeOrganization.id,
      error,
    });
    fail(
      isAppError(error)
        ? error.publicMessage
        : "The document could not be indexed.",
    );
  }
  logger.info("knowledge.upload_ingested", {
    userId: context.user.id,
    organizationId: context.activeOrganization.id,
    documentId: result.documentId,
    duplicate: result.duplicate,
    chunkCount: result.chunkCount,
    sizeBytes: extracted.sizeBytes,
  });

  revalidatePath("/knowledge");
  revalidatePath("/dashboard");
  redirect(`/knowledge?saved=${result.duplicate ? "duplicate" : "1"}`);
}

export async function deleteKnowledgeAction(
  formData: FormData,
): Promise<void> {
  const context = await requireOrganizationContext();
  if (!canManageOrganization(context.role)) {
    fail("Only owners and admins can delete knowledge.");
  }

  const documentId = field(formData, "documentId");
  if (!documentId) fail("Missing document id.");

  try {
    await deleteKnowledgeDocument(
      context.supabase,
      context.activeOrganization.id,
      documentId,
    );
  } catch (error) {
    fail(
      isAppError(error)
        ? error.publicMessage
        : "The document could not be deleted.",
    );
  }

  logger.info("knowledge.deleted", {
    userId: context.user.id,
    organizationId: context.activeOrganization.id,
    documentId,
  });

  revalidatePath("/knowledge");
  revalidatePath("/dashboard");
  redirect("/knowledge?saved=deleted");
}
