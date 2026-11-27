import { NextResponse } from "next/server";
import { apiError, readJson } from "@/lib/api/respond";
import { confirmBrainAction } from "@/lib/brain";
import { getConversationBySession } from "@/lib/brain/repository";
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
import { confirmationRequestSchema } from "@/lib/validation/chat";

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
      throw new AppError("internal", "Confirmation rate limit exceeded", {
        status: 429,
        publicMessage: "Too many attempts. Please wait a moment.",
      });
    }

    const body = await readJson(request);
    if (!body.ok) return body.response;

    const parsed = confirmationRequestSchema.safeParse(body.value);
    if (!parsed.success) {
      throw new AppError("validation", "Invalid confirmation request", {
        publicMessage: "That confirmation is not valid.",
      });
    }

    const conversation = await getConversationBySession(service, {
      sessionId: session.id,
      employeeId: employee.id,
      organizationId: employee.organizationId,
    });

    if (!conversation) {
      throw new AppError("not_found", "Conversation missing for session", {
        publicMessage: "That confirmation is no longer valid.",
      });
    }

    const organizationName = await getOrganizationName(
      service,
      employee.organizationId,
    );

    const reply = await confirmBrainAction({
      service,
      employee,
      organizationName,
      conversation,
      actionId: parsed.data.actionId,
      token: parsed.data.token,
      actor: { type: "customer", id: session.id },
    });

    await touchEmployeeSession(service, session);

    return NextResponse.json({ reply });
  } catch (error) {
    return apiError(error, "public_chat.confirm_failed");
  }
}
