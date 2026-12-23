import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getOrganizationContext } from "@/lib/auth/session";
import { canManageOrganization } from "@/lib/auth/roles";
import { isAppError } from "@/lib/errors";
import { extractUpload } from "@/lib/knowledge/extract";
import { extractFactCandidates } from "@/lib/knowledge/fact-candidates";

const headers = { "Cache-Control": "private, no-store" };

function refuse(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers });
}

// Accept only same-origin requests on the current host, so local ports and the
// deployed site work without a fixed allowlist.
function isAllowedOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const requestUrl = new URL(request.url);
    const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim()
      || request.headers.get("host") || requestUrl.host;
    const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim()
      || requestUrl.protocol.replace(":", "");
    return new URL(origin).origin === `${protocol}://${host}`;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  try {
    if (!isAllowedOrigin(request)) {
      return refuse(403, "Invalid request origin.");
    }

    const context = await getOrganizationContext();
    if (!context) {
      return refuse(401, "Authentication required.");
    }
    if (
      !canManageOrganization(context.role) ||
      context.activeOrganization.id !== request.headers.get("x-workspace-id")
    ) {
      return refuse(403, "Workspace manager role required.");
    }

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return refuse(400, "Choose a PDF file to extract facts from.");
    }
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      return refuse(400, "Upload a text-based PDF file (.pdf).");
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const digest = createHash("sha256").update(bytes).digest("hex");
    const extracted = await extractUpload(file);
    const { facts, truncated } = extractFactCandidates(extracted.text);

    if (facts.length === 0) {
      return refuse(422, "No reviewable fact sentences could be extracted from this PDF.");
    }

    return NextResponse.json({ facts, digest, truncated }, { headers });
  } catch (error) {
    if (isAppError(error)) {
      return refuse(422, error.publicMessage);
    }
    return refuse(500, "Could not read this PDF for fact review.");
  }
}
