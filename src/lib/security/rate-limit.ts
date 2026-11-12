import "server-only";

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/errors";

export const RATE_LIMITS = {
  sessionPerMinute: 10,
  messagesPerMinute: 12,
  messagesPerSession: 40,
} as const;

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return (
    first ||
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("cf-connecting-ip")?.trim() ||
    "unknown"
  );
}

/** Store a salted digest, never the raw address. */
export function hashIp(ip: string): string {
  const salt = process.env.CHAT_IP_SALT?.trim() || "aeo-local-ip";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}

export async function consumeRateLimit(
  service: SupabaseClient,
  bucket: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const { data, error } = await service.rpc("consume_rate_limit", {
    p_bucket: bucket,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });

  if (error) {
    throw new AppError("internal", "Rate limit check failed", {
      publicMessage:
        "Chat is temporarily unavailable. Please try again in a moment.",
      cause: error,
    });
  }

  return data === true;
}

export function sessionBucket(sessionId: string): string {
  return `session:${sessionId}`;
}

export function ipBucket(ipHash: string): string {
  return `ip:${ipHash}`;
}
