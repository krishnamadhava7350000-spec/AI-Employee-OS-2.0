import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EmployeeRecord } from "@/lib/data/employees";
import { AppError } from "@/lib/errors";

export const CHAT_COOKIE = "aeo_chat";
export const CHAT_SESSION_HEADER = "x-chat-session";
export const CHAT_COOKIE_MAX_AGE = 60 * 60 * 24;
const SESSION_TTL_MS = CHAT_COOKIE_MAX_AGE * 1000;

export type EmployeeSessionRecord = {
  id: string;
  organizationId: string;
  employeeId: string;
  origin: string | null;
  messageCount: number;
  expiresAt: string;
};

type SessionRow = {
  id: string;
  organization_id: string;
  employee_id: string;
  token_hash: string;
  origin: string | null;
  status: string;
  message_count: number;
  expires_at: string;
};

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function parseChatSessionToken(
  value: string | null | undefined,
): { sessionId: string; token: string } | null {
  if (!value) return null;
  const dot = value.indexOf(".");
  if (dot <= 0 || dot === value.length - 1) return null;

  const sessionId = value.slice(0, dot);
  const token = value.slice(dot + 1);
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      sessionId,
    ) ||
    !/^[A-Za-z0-9_-]{43}$/.test(token)
  ) {
    return null;
  }

  return { sessionId, token };
}

export async function readChatCookie(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(CHAT_COOKIE)?.value;
}

/**
 * Embedded chat runs in a third-party iframe, where browsers may refuse the
 * session cookie. The same session token is therefore also returned to the
 * client and sent as a header. The cookie remains the fallback for the hosted
 * page and for browsers that do allow the cookie.
 */
export async function readChatSessionValue(
  request: Request,
): Promise<string | undefined> {
  const header = request.headers.get(CHAT_SESSION_HEADER)?.trim();
  if (header) return header;
  return readChatCookie();
}

export async function setChatCookie(
  sessionId: string,
  token: string,
): Promise<void> {
  const store = await cookies();
  store.set(CHAT_COOKIE, `${sessionId}.${token}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: CHAT_COOKIE_MAX_AGE,
  });
}

export async function clearChatCookie(): Promise<void> {
  const store = await cookies();
  store.set(CHAT_COOKIE, "", { path: "/", maxAge: 0 });
}

export async function startEmployeeSession(
  service: SupabaseClient,
  employee: EmployeeRecord,
  input: { origin: string | null; ipHash: string },
): Promise<{ session: EmployeeSessionRecord; token: string }> {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

  const { data, error } = await service
    .from("employee_sessions")
    .insert({
      organization_id: employee.organizationId,
      employee_id: employee.id,
      token_hash: tokenHash,
      origin: input.origin,
      ip_hash: input.ipHash,
      expires_at: expiresAt,
    })
    .select("id, organization_id, employee_id, origin, message_count, expires_at")
    .single();

  if (error) {
    throw new AppError("internal", "Failed to create chat session", {
      cause: error,
      publicMessage: "A chat session could not be started. Please try again.",
    });
  }

  return {
    session: {
      id: String(data.id),
      organizationId: String(data.organization_id),
      employeeId: String(data.employee_id),
      origin: (data.origin as string | null) ?? null,
      messageCount: Number(data.message_count ?? 0),
      expiresAt: String(data.expires_at),
    },
    token,
  };
}

/**
 * Verifies the cookie against the stored hash and the employee it was issued
 * for. Any mismatch is a generic 401: no distinction between expired, revoked
 * and forged sessions is exposed.
 */
export async function loadEmployeeSession(
  service: SupabaseClient,
  employee: EmployeeRecord,
  sessionValue: string | undefined,
): Promise<EmployeeSessionRecord> {
  const parsed = parseChatSessionToken(sessionValue);
  if (!parsed) {
    throw new AppError("unauthenticated", "Missing chat session", {
      publicMessage: "That chat session has expired. Start a new chat.",
    });
  }

  const { data, error } = await service
    .from("employee_sessions")
    .select(
      "id, organization_id, employee_id, token_hash, origin, status, message_count, expires_at",
    )
    .eq("id", parsed.sessionId)
    .eq("employee_id", employee.id)
    .eq("organization_id", employee.organizationId)
    .maybeSingle();

  if (error) {
    throw new AppError("internal", "Failed to load chat session", {
      cause: error,
    });
  }
  if (!data) {
    throw new AppError("unauthenticated", "Chat session not found", {
      publicMessage: "That chat session has expired. Start a new chat.",
    });
  }

  const row = data as unknown as SessionRow;
  const expected = Buffer.from(row.token_hash, "hex");
  const actual = Buffer.from(hashSessionToken(parsed.token), "hex");

  if (
    expected.length !== actual.length ||
    !timingSafeEqual(expected, actual) ||
    row.status !== "active" ||
    row.employee_id !== employee.id ||
    new Date(row.expires_at).getTime() <= Date.now()
  ) {
    throw new AppError("unauthenticated", "Invalid chat session", {
      publicMessage: "That chat session has expired. Start a new chat.",
    });
  }

  return {
    id: row.id,
    organizationId: row.organization_id,
    employeeId: row.employee_id,
    origin: row.origin,
    messageCount: row.message_count,
    expiresAt: row.expires_at,
  };
}

export async function reserveChatTurn(
  service: SupabaseClient,
  session: EmployeeSessionRecord,
  turnId: string,
  limit: number,
): Promise<void> {
  const { data, error } = await service.rpc("reserve_chat_turn", {
    p_session: session.id, p_org: session.organizationId, p_employee: session.employeeId,
    p_turn: turnId, p_limit: limit,
  });
  if (error) throw new AppError("internal", "Chat quota reservation failed", { cause: error });
  if (data === "reserved") return;
  if (data === "duplicate") throw new AppError("conflict", "Chat turn already received", {
    publicMessage: "This message was already submitted.",
  });
  if (data === "expired") throw new AppError("unauthenticated", "Chat session is closed", {
    publicMessage: "That chat session has expired. Start a new chat.",
  });
  if (data === "limit") throw new AppError("internal", "Session message limit reached", {
    status: 429, publicMessage: "This chat has reached its message limit. Start a new chat to continue.",
  });
  throw new AppError("internal", "Unexpected chat quota response");
}
