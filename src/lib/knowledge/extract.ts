import "server-only";

import { extractText } from "unpdf";
import { AppError } from "@/lib/errors";
import { normalizeText, sanitizeFileName } from "@/lib/text";
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  MAX_EXTRACTED_CHARS,
  MAX_UPLOAD_BYTES,
} from "@/lib/validation/knowledge";

export type ExtractedUpload = {
  text: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot === -1 ? "" : fileName.slice(dot + 1).toLowerCase();
}

export async function extractUpload(file: File): Promise<ExtractedUpload> {
  if (!(file instanceof File) || file.size === 0) {
    throw new AppError("validation", "Upload is empty", {
      publicMessage: "Choose a file with content.",
    });
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    throw new AppError("validation", "Upload exceeds size limit", {
      publicMessage: "Files must be 5 MB or smaller.",
    });
  }

  const fileName = sanitizeFileName(file.name);
  const extension = extensionOf(fileName);
  if (
    !(ALLOWED_UPLOAD_EXTENSIONS as readonly string[]).includes(extension)
  ) {
    throw new AppError("validation", "Unsupported upload extension", {
      publicMessage: "Upload a .txt, .md, .csv, .json or .pdf file.",
    });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.byteLength !== file.size || buffer.byteLength === 0) {
    throw new AppError("validation", "Upload changed while reading", {
      publicMessage: "The upload could not be read. Please try again.",
    });
  }

  let extracted: string;
  if (extension === "pdf") {
    if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
      throw new AppError("validation", "File is not a PDF", {
        publicMessage: "That file does not look like a valid PDF.",
      });
    }
    try {
      const result = await extractText(new Uint8Array(buffer), {
        mergePages: true,
      });
      extracted = result.text;
    } catch (error) {
      throw new AppError("validation", "PDF extraction failed", {
        publicMessage:
          "The PDF text could not be extracted. Try a text-based PDF or paste the content instead.",
        cause: error,
      });
    }
  } else {
    if (buffer.includes(0)) {
      throw new AppError("validation", "Upload contains binary data", {
        publicMessage: "That file contains binary data and cannot be read as text.",
      });
    }
    try {
      extracted = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch (error) {
      throw new AppError("validation", "Upload is not valid UTF-8", {
        publicMessage: "The file must be UTF-8 encoded text.",
        cause: error,
      });
    }
  }

  const text = normalizeText(extracted);
  if (text.length < 20) {
    throw new AppError("validation", "Upload has too little text", {
      publicMessage:
        "The document needs at least 20 characters of extractable text.",
    });
  }
  if (text.length > MAX_EXTRACTED_CHARS) {
    throw new AppError("validation", "Extracted text too large", {
      publicMessage: `The extracted text must be ${MAX_EXTRACTED_CHARS.toLocaleString()} characters or fewer.`,
    });
  }

  return {
    text,
    fileName,
    mimeType: file.type?.trim() || "application/octet-stream",
    sizeBytes: buffer.byteLength,
  };
}
