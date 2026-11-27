import { NextResponse } from "next/server";
import { apiError } from "@/lib/api/respond";
import { createConversation } from "@/lib/brain/repository";
import { getEmployeeByPublicId } from "@/lib/data/employees";
import { getSiteUrl } from "@/lib/env";
import { AppError } from "@/lib/errors";
import {
  setChatCookie,
  startEmployeeSession,
} from "@/lib/public-chat/session";
import { isOriginAllowed, normalizeOrigin } from "@/lib/security/origin";
import {
  clientIp,
  consumeRateLimit,
  hashIp,
  ipBucket,
  RATE_LIMITS,
} from "@/lib/security/rate-limit";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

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

    const origin = normalizeOrigin(request.headers.get("origin"));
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
    const allowed = await consumeRateLimit(
      service,
      ipBucket("start", ip, employee.id),
      RATE_LIMITS.sessionPerMinute,
      60,
    );
    if (!allowed) {
      throw new AppError("internal", "Session rate limit exceeded", {
        status: 429,
        publicMessage:
          "Too many chat sessions were started. Please wait a minute and try again.",
      });
    }

    const { session, token } = await startEmployeeSession(service, employee, {
      origin,
      ipHash: hashIp(ip),
    });

    try {
      await createConversation(service, employee, {
        channel: "web",
        sessionId: session.id,
      });
    } catch (error) {
      await service
        .from("employee_sessions")
        .delete()
        .eq("id", session.id)
        .eq("organization_id", employee.organizationId);
      throw error;
    }

    await setChatCookie(session.id, token);

    return NextResponse.json({
      // Embedded chat cannot rely on a third-party cookie; the client sends
      // this token as the x-chat-session header on subsequent requests.
      sessionToken: `${session.id}.${token}`,
      employee: {
        name: employee.name,
        roleTitle: employee.roleTitle,
        greeting: employee.greeting,
      },
    });
  } catch (error) {
    return apiError(error, "public_chat.session_failed");
  }
}
