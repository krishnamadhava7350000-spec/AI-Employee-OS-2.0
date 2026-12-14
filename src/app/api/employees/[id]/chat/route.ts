import { canManageOrganization } from "@/lib/auth/roles";
import { NextResponse } from "next/server";
import { apiError, readJson } from "@/lib/api/respond";
import { getOrganizationContext } from "@/lib/auth/session";
import { runBrain } from "@/lib/brain";
import {
  createConversation,
  getConversationById,
} from "@/lib/brain/repository";
import { getEmployee } from "@/lib/data/employees";
import { getSiteUrl } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { isOriginAllowed } from "@/lib/security/origin";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { internalChatRequestSchema } from "@/lib/validation/chat";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getOrganizationContext();
    if (!session) {
      throw new AppError("unauthenticated", "No active organization session", {
        publicMessage: "Sign in to use the playground.",
      });
    }

    if (
      !isOriginAllowed({
        originHeader: request.headers.get("origin"),
        allowedOrigins: [],
        requestUrl: request.url,
        siteUrl: getSiteUrl(),
      })
    ) {
      throw new AppError("forbidden", "Cross-origin playground request", {
        publicMessage: "This request was blocked.",
      });
    }

    const { id } = await context.params;
    const service = createSupabaseServiceClient();
    const employee = await getEmployee(
      session.supabase,
      session.activeOrganization.id,
      id,
    );

    if (!employee) {
      throw new AppError("not_found", "Employee not found", {
        publicMessage: "That employee could not be found.",
      });
    }
    if (employee.status === "archived") {
      throw new AppError("validation", "Archived employee playground blocked", {
        publicMessage: "Archived employees cannot be tested.",
      });
    }

    const body = await readJson(request);
    if (!body.ok) return body.response;

    const parsed = internalChatRequestSchema.safeParse(body.value);
    if (!parsed.success) {
      throw new AppError("validation", "Invalid playground message", {
        publicMessage:
          parsed.error.issues[0]?.message ?? "Check your message and try again.",
      });
    }

    if (parsed.data.revision && !canManageOrganization(session.role)) {
      throw new AppError("forbidden", "Only managers can preview a revision");
    }
    let conversation;
    if (parsed.data.conversationId) {
      const existing = await getConversationById(
        service,
        parsed.data.conversationId,
        employee.organizationId,
      );
      if (
        !existing ||
        existing.employeeId !== employee.id ||
        existing.channel !== "internal" ||
        (existing.revision?.trial && !canManageOrganization(session.role)) ||
        (parsed.data.revision && existing.revision?.revision !== parsed.data.revision)
      ) {
        throw new AppError("not_found", "Playground conversation not found", {
          publicMessage: "That conversation could not be found.",
        });
      }
      conversation = existing;
    } else {
      conversation = await createConversation(service, employee, {
        channel: "internal", revision: parsed.data.revision,
      });
    }

    const reply = await runBrain({
      service,
      employee,
      organizationName: session.activeOrganization.name,
      conversation,
      userText: parsed.data.message,
      callDirection: parsed.data.callDirection,
      requestedCallback: parsed.data.requestedCallback,
      channel: "internal",
      actor: { type: "user", id: session.user.id },
    });

    return NextResponse.json({ conversationId: conversation.id, reply });
  } catch (error) {
    return apiError(error, "internal_chat.failed");
  }
}
