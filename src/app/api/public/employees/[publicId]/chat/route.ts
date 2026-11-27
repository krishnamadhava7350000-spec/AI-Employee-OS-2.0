import { NextResponse } from "next/server";
import { apiError, readJson } from "@/lib/api/respond";
import { runBrain } from "@/lib/brain";
import {
  createConversation,
  getConversationBySession,
} from "@/lib/brain/repository";
import { getEmployeeByPublicId } from "@/lib/data/employees";
import { getOrganizationName } from "@/lib/data/orgs";
import { getSiteUrl } from "@/lib/env";
import { AppError } from "@/lib/errors";
import {
  loadEmployeeSession,
  readChatSessionValue,
  touchEmployeeSession,
} from "@/lib/public-chat/session";
import { isOriginAllowed } from "@/lib/security/origin";
import {
  RATE_LIMITS,
  clientIp,
  consumeRateLimit,
  ipBucket,
  sessionBucket,
} from "@/lib/security/rate-limit";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { publicChatRequestSchema } from "@/lib/validation/chat";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> },
) {
  try {
    const { publicId } = await context.params;
    const service = createSupabaseServiceClient();
    const employee = await getEmployeeByPublicId(service, publicId);

    if (!employee || employee.status !== "active") {
      throw new AppError("not_found", "Public employee unavailable", {
        publicMessage: "This assistant is not available.",
      });
    }

    const session = await loadEmployeeSession(
      service,
      employee,
      await readChatSessionValue(request),
    );

    if (
      !isOriginAllowed({
        originHeader: request.headers.get("origin"),
        allowedOrigins: employee.allowedOrigins,
        requestUrl: request.url,
        siteUrl: getSiteUrl(),
      })
    ) {
      throw new AppError("forbidden", "Origin not allowed for employee", {
        publicMessage: "This site is not allowed to chat with this assistant.",
      });
    }

    const ip = clientIp(request);
    const [sessionAllowed, ipAllowed] = await Promise.all([
      consumeRateLimit(
        service,
        sessionBucket(session.id),
        RATE_LIMITS.messagesPerMinute,
        60,
      ),
      consumeRateLimit(service, ipBucket("action", ip, employee.id), RATE_LIMITS.actionsPerMinutePerIp, 60),
    ]);

    if (!sessionAllowed || !ipAllowed) {
      throw new AppError("internal", "Chat rate limit exceeded", {
        status: 429,
        publicMessage: "You're sending messages too quickly. Please wait a moment.",
      });
    }

    if (session.messageCount >= RATE_LIMITS.messagesPerSession) {
      throw new AppError("internal", "Session message limit reached", {
        status: 429,
        publicMessage:
          "This chat has reached its message limit. Start a new chat to continue.",
      });
    }

    const body = await readJson(request);
    if (!body.ok) return body.response;

    const parsed = publicChatRequestSchema.safeParse(body.value);
    if (!parsed.success) {
      throw new AppError("validation", "Invalid chat message", {
        publicMessage:
          parsed.error.issues[0]?.message ?? "Check your message and try again.",
      });
    }

    const existing = await getConversationBySession(service, {
      sessionId: session.id,
      employeeId: employee.id,
      organizationId: employee.organizationId,
    });

    const conversation =
      existing ??
      (await createConversation(service, employee, {
        channel: "web",
        sessionId: session.id,
      }));

    const organizationName = await getOrganizationName(
      service,
      employee.organizationId,
    );

    const reply = await runBrain({
      service,
      employee,
      organizationName,
      conversation,
      userText: parsed.data.message,
      channel: "web",
      actor: { type: "customer", id: session.id },
    });

    await touchEmployeeSession(service, session);

    return NextResponse.json({ reply });
  } catch (error) {
    return apiError(error, "public_chat.message_failed");
  }
}
