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
  try {
    return { ok: true, value: await request.json() };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Send a JSON body." },
        { status: 400 },
      ),
    };
  }
}
