import { NextResponse } from "next/server";
import { apiError, readJson } from "@/lib/api/respond";
import { getOrganizationContext } from "@/lib/auth/session";
import { confirmBrainAction } from "@/lib/brain";
import { getConversationById } from "@/lib/brain/repository";
import { getEmployee } from "@/lib/data/employees";
import { getSiteUrl } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { isOriginAllowed } from "@/lib/security/origin";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { internalConfirmationRequestSchema } from "@/lib/validation/chat";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getOrganizationContext();
    if (!session) {
      throw new AppError("unauthenticated", "No active organization session", {
        publicMessage: "Sign in to confirm a playground action.",
      });
    }

    if (!isOriginAllowed({
      originHeader: request.headers.get("origin"),
      allowedOrigins: [],
      requestUrl: request.url,
      siteUrl: getSiteUrl(),
    })) {
      throw new AppError("forbidden", "Cross-origin playground confirmation", {
        publicMessage: "This request was blocked.",
      });
    }

    const body = await readJson(request);
    if (!body.ok) return body.response;
    const parsed = internalConfirmationRequestSchema.safeParse(body.value);
    if (!parsed.success) {
      throw new AppError("validation", "Invalid playground confirmation", {
        publicMessage: "That confirmation is not valid.",
      });
    }

    const { id } = await context.params;
    const employee = await getEmployee(session.supabase, session.activeOrganization.id, id);
    if (!employee || employee.status === "archived") {
      throw new AppError("not_found", "Playground employee unavailable", {
        publicMessage: "This assistant is not available.",
      });
    }

    const service = createSupabaseServiceClient();
    const { conversationId, actionId, token } = parsed.data;
    const conversation = await getConversationById(service, conversationId, employee.organizationId);
    if (!conversation || conversation.employeeId !== employee.id || conversation.channel !== "internal") {
      throw new AppError("not_found", "Playground conversation unavailable", {
        publicMessage: "That confirmation is no longer valid.",
      });
    }

    const reply = await confirmBrainAction({
      service,
      employee,
      organizationName: session.activeOrganization.name,
      conversation,
      actionId,
      token,
      actor: { type: "user", id: session.user.id },
    });
    return NextResponse.json({ reply });
  } catch (error) {
    return apiError(error, "internal_chat.confirm_failed");
  }
}
