"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { OrganizationContext } from "@/lib/auth/session";
import { requireOrganizationContext } from "@/lib/auth/session";
import { canManageOrganization } from "@/lib/auth/roles";
import {
  createEmployee,
  deleteEmployee,
  setEmployeeStatus,
  updateEmployee,
} from "@/lib/data/employees";
import { isAppError } from "@/lib/errors";
import { logger } from "@/lib/logging/logger";
import {
  employeeFormSchema,
  employeeIdSchema,
  employeeStatusSchema,
} from "@/lib/validation/employee";

function field(formData: FormData, key: string, fallback = ""): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : fallback;
}

function readForm(formData: FormData) {
  return employeeFormSchema.safeParse({
    name: field(formData, "name"),
    roleTitle: field(formData, "roleTitle"),
    persona: field(formData, "persona"),
    tone: field(formData, "tone"),
    languages: field(formData, "languages", "en"),
    goals: field(formData, "goals"),
    knowledgeAccess: field(formData, "knowledgeAccess", "all"),
    allowedTools: formData.getAll("allowedTools").map(String),
    greeting: field(formData, "greeting"),
    escalationMessage: field(
      formData,
      "escalationMessage",
      "I'll pass this to a teammate who can help.",
    ),
    widgetEnabled: formData.get("widgetEnabled"),
    allowedOrigins: field(formData, "allowedOrigins"),
  });
}

function fail(path: string, message: string): never {
  const safe = message.slice(0, 220);
  redirect(`${path}?error=${encodeURIComponent(safe)}`);
}

function firstIssue(
  issues: { message: string }[],
  fallback: string,
): string {
  return issues[0]?.message || fallback;
}

async function syncKnowledgeScopes(
  context: OrganizationContext,
  employeeId: string,
  mode: "all" | "selected" | "none",
  documentIds: string[],
): Promise<void> {
  const organizationId = context.activeOrganization.id;

  const { error: deleteError } = await context.supabase
    .from("employee_knowledge_scopes")
    .delete()
    .eq("employee_id", employeeId)
    .eq("organization_id", organizationId);

  if (deleteError) {
    throw new Error(`Failed to clear knowledge scopes: ${deleteError.message}`);
  }

  if (mode !== "selected") return;

  const validIds = [
    ...new Set(documentIds.filter((id) => employeeIdSchema.safeParse(id).success)),
  ];
  if (validIds.length === 0) return;

  const { data, error } = await context.supabase
    .from("knowledge_documents")
    .select("id")
    .eq("organization_id", organizationId)
    .in("id", validIds);

  if (error) {
    throw new Error(`Failed to validate knowledge documents: ${error.message}`);
  }

  const allowed = (data ?? []).map((row) => String(row.id));
  if (allowed.length === 0) return;

  const { error: insertError } = await context.supabase
    .from("employee_knowledge_scopes")
    .insert(
      allowed.map((documentId) => ({
        employee_id: employeeId,
        document_id: documentId,
        organization_id: organizationId,
      })),
    );

  if (insertError) {
    throw new Error(`Failed to save knowledge scopes: ${insertError.message}`);
  }
}

export async function createEmployeeAction(formData: FormData): Promise<void> {
  const context = await requireOrganizationContext();
  if (!canManageOrganization(context.role)) {
    fail("/employees/new", "Only owners and admins can create employees.");
  }
  if (field(formData, "organizationId") !== context.activeOrganization.id) {
    fail("/employees/new", "The active workspace changed. Review the employee setup before saving.");
  }

  const parsed = readForm(formData);
  if (!parsed.success) {
    fail("/employees/new", firstIssue(parsed.error.issues, "Check the form."));
  }

  let employeeId: string;
  try {
    employeeId = await createEmployee(
      context.supabase,
      context.activeOrganization.id,
      parsed.data,
    );
  } catch (error) {
    logger.error("employee.create_failed", {
      userId: context.user.id,
      organizationId: context.activeOrganization.id,
      error,
    });
    fail(
      "/employees/new",
      isAppError(error)
        ? error.publicMessage
        : "The employee could not be created.",
    );
  }

  try {
    await syncKnowledgeScopes(
      context,
      employeeId,
      parsed.data.knowledgeAccess,
      formData.getAll("documentIds").map(String),
    );
  } catch (error) {
    logger.error("employee.scope_failed", {
      userId: context.user.id,
      organizationId: context.activeOrganization.id,
      employeeId,
      error,
    });
    fail(
      `/employees/${employeeId}`,
      "The employee was created, but the selected knowledge could not be saved. Edit the employee to try again.",
    );
  }

  logger.info("employee.created", {
    userId: context.user.id,
    organizationId: context.activeOrganization.id,
    employeeId,
  });

  revalidatePath("/employees");
  revalidatePath("/dashboard");
  redirect(`/employees/${employeeId}?created=1`);
}

export async function updateEmployeeAction(formData: FormData): Promise<void> {
  const context = await requireOrganizationContext();
  const employeeId = field(formData, "employeeId");
  const path = `/employees/${employeeId}`;

  if (!canManageOrganization(context.role)) {
    fail(path, "Only owners and admins can edit employees.");
  }
  if (!employeeIdSchema.safeParse(employeeId).success) {
    fail("/employees", "That employee id is invalid.");
  }

  const parsed = readForm(formData);
  if (!parsed.success) {
    fail(path, firstIssue(parsed.error.issues, "Check the form."));
  }

  const statusRaw = field(formData, "status");
  const statusParsed = employeeStatusSchema.safeParse(statusRaw);

  try {
    await updateEmployee(
      context.supabase,
      context.activeOrganization.id,
      employeeId,
      parsed.data,
      statusParsed.success ? statusParsed.data : undefined,
    );

    await syncKnowledgeScopes(
      context,
      employeeId,
      parsed.data.knowledgeAccess,
      formData.getAll("documentIds").map(String),
    );
  } catch (error) {
    logger.error("employee.update_failed", {
      userId: context.user.id,
      organizationId: context.activeOrganization.id,
      employeeId,
      error,
    });
    fail(
      path,
      isAppError(error)
        ? error.publicMessage
        : "The employee was saved, but some settings could not be updated.",
    );
  }

  logger.info("employee.updated", {
    userId: context.user.id,
    organizationId: context.activeOrganization.id,
    employeeId,
  });

  revalidatePath("/employees");
  revalidatePath(path);
  revalidatePath("/dashboard");
  redirect(`${path}?saved=1`);
}

export async function setEmployeeStatusAction(
  formData: FormData,
): Promise<void> {
  const context = await requireOrganizationContext();
  const employeeId = field(formData, "employeeId");
  const path = `/employees/${employeeId}`;
  const status = employeeStatusSchema.safeParse(field(formData, "status"));

  if (!canManageOrganization(context.role)) {
    fail(path, "Only owners and admins can change lifecycle status.");
  }
  if (!employeeIdSchema.safeParse(employeeId).success || !status.success) {
    fail("/employees", "That lifecycle change is invalid.");
  }

  try {
    await setEmployeeStatus(
      context.supabase,
      context.activeOrganization.id,
      employeeId,
      status.data,
    );
  } catch (error) {
    fail(
      path,
      isAppError(error)
        ? error.publicMessage
        : "The lifecycle change could not be applied.",
    );
  }

  logger.info("employee.status_changed", {
    userId: context.user.id,
    organizationId: context.activeOrganization.id,
    employeeId,
    status: status.data,
  });

  revalidatePath("/employees");
  revalidatePath(path);
  revalidatePath("/dashboard");
  redirect(`${path}?saved=1`);
}

export async function deleteEmployeeAction(formData: FormData): Promise<void> {
  const context = await requireOrganizationContext();
  const employeeId = field(formData, "employeeId");
  const path = `/employees/${employeeId}`;

  if (!canManageOrganization(context.role)) {
    fail(path, "Only owners and admins can delete employees.");
  }
  if (!employeeIdSchema.safeParse(employeeId).success) {
    fail("/employees", "That employee id is invalid.");
  }

  try {
    await deleteEmployee(
      context.supabase,
      context.activeOrganization.id,
      employeeId,
    );
  } catch (error) {
    fail(
      path,
      isAppError(error)
        ? error.publicMessage
        : "The employee could not be deleted.",
    );
  }

  logger.info("employee.deleted", {
    userId: context.user.id,
    organizationId: context.activeOrganization.id,
    employeeId,
  });

  revalidatePath("/employees");
  revalidatePath("/dashboard");
  redirect("/employees");
}
