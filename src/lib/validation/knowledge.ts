import { z } from "zod";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_EXTRACTED_CHARS = 500_000;
export const MAX_CHUNKS = 2000;

export const ALLOWED_UPLOAD_EXTENSIONS = [
  "txt",
  "md",
  "csv",
  "json",
  "pdf",
] as const;

export const knowledgeTitleSchema = z
  .string()
  .trim()
  .min(2, "Use at least 2 characters")
  .max(160);

export const knowledgeTextSchema = z.object({
  title: knowledgeTitleSchema,
  content: z
    .string()
    .trim()
    .min(20, "Add at least 20 characters of knowledge")
    .max(MAX_EXTRACTED_CHARS, "That document is too large"),
});

export type KnowledgeTextInput = z.infer<typeof knowledgeTextSchema>;
