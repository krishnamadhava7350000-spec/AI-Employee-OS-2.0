import "server-only";

import { createHash } from "node:crypto";
import { isIP } from "node:net";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/errors";

export const RATE_LIMITS = {
  sessionPerMinute: 10,
  actionsPerMinutePerIp: 30,
  messagesPerMinute: 12,
  messagesPerSession: 40,
} as const;

const trustedHeaders = ["x-forwarded-for", "x-real-ip", "cf-connecting-ip"] as const;
type IpHeader = (typeof trustedHeaders)[number];

function readIp(request: Request, header: IpHeader): string | null {
  const value = request.headers.get(header);
  const ip = (header === "x-forwarded-for" ? value?.split(",").at(-1) : value)?.trim();
  if (!ip) return null;
  const family = isIP(ip);
  if (family === 4) return ip;
  if (family === 6 && !ip.includes("%")) return new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  return null;
}

export function clientIp(request: Request): string {
  const configured = process.env.CHAT_CLIENT_IP_HEADER?.trim().toLowerCase();
  const header = trustedHeaders.find((candidate) => candidate === configured);
  if (configured) return header ? readIp(request, header) ?? "unknown" : "unknown";
  if (process.env.NODE_ENV === "production") return "unknown";
  return trustedHeaders.map((candidate) => readIp(request, candidate)).find(Boolean) ?? "unknown";
}

export function trustedIpSaltReady(): boolean {
  if (process.env.NODE_ENV !== "production" || !process.env.CHAT_CLIENT_IP_HEADER?.trim()) return true;
  const header = process.env.CHAT_CLIENT_IP_HEADER.trim().toLowerCase();
  return trustedHeaders.some((name) => name === header) && (process.env.CHAT_IP_SALT?.trim().length ?? 0) >= 32;
}

/** Store a salted digest, never the raw address. */
export function hashIp(ip: string): string {
  if (!trustedIpSaltReady()) {
    throw new AppError("configuration", "Public chat trusted IP configuration is incomplete");
  }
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

export function ipBucket(kind: "start" | "action", ip: string, employeeId: string): string {
  const key = ip === "unknown" ? `employee:${employeeId}` : hashIp(ip);
  return `ip:${kind}:${key}`;
}
