import { readBoundedJson } from "@/lib/api/json-body";
import { NextResponse } from "next/server";
import { isAppError } from "@/lib/errors";
import { logger } from "@/lib/logging/logger";

export function apiError(error: unknown, event: string): NextResponse {
  logger.error(event, { error });

  if (isAppError(error)) {
    return NextResponse.json(
      { error: error.publicMessage },
      { status: error.status },
    );
  }

  return NextResponse.json(
    { error: "Something went wrong. Please try again." },
    { status: 500 },
  );
}

export async function readJson(
  request: Request,
): Promise<{ ok: true; value: unknown } | { ok: false; response: NextResponse }> {
  const body = await readBoundedJson(request);
  if ("payload" in body) return { ok: true, value: body.payload };
  const message = body.status === 413 ? "This request is too large."
    : body.status === 415 ? "Use the application/json content type." : "Send a JSON body.";
  return { ok: false, response: NextResponse.json({ error: message }, { status: body.status }) };
}
