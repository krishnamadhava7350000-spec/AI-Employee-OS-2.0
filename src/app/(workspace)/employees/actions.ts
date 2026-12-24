"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOrganizationContext } from "@/lib/auth/session";
import { canManageOrganization } from "@/lib/auth/roles";
import {
  getEmployee,
  saveEmployeeConfiguration,
  deleteEmployee,
  setEmployeeStatus,
} from "@/lib/data/employees";
import { profileSchema } from "@/lib/data/revisions";
import {
  evaluatePromotionPolicyGate,
  toPromotionGateProfile,
} from "@/lib/employee-policy-gate";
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
    voiceProfile: formData.get("voiceProfile") ?? undefined,
    captureFields: formData.has("voiceProfile") ? formData.getAll("captureFields") : undefined,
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

function selectedDocuments(formData: FormData, mode: string, path: string): string[] {
  if (mode !== "selected") return [];
  const ids = formData.getAll("documentIds").map(String);
  if (ids.some((id) => !employeeIdSchema.safeParse(id).success)) {
    fail(path, "Review the selected documents and try again.");
  }
  return ids;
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

  const documents = selectedDocuments(formData, parsed.data.knowledgeAccess, "/employees/new");
  let employeeId: string;
  try {
    employeeId = await saveEmployeeConfiguration(
      context.supabase,
      context.activeOrganization.id,
      parsed.data,
      documents,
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

  const updatedAt = field(formData, "updatedAt");
  if (!updatedAt || !Number.isFinite(Date.parse(updatedAt))) {
    fail(path, "Reload the employee before saving changes.");
  }
  if (field(formData, "intent") === "trial") {
    const draft = parsed.data;
    const result = await context.supabase.rpc("stage_employee_profile", {
      p_org: context.activeOrganization.id, p_employee: employeeId, p_stamp: updatedAt,
      p_profile: {
        name: draft.name, role_title: draft.roleTitle, greeting: draft.greeting,
        persona: draft.persona, languages: draft.languages, goals: draft.goals, tone: draft.tone,
        escalation_message: draft.escalationMessage, voice_profile: draft.voiceProfile, capture_fields: draft.captureFields,
      },
    });
    if (result.error || typeof result.data !== "number") fail(path, "Could not stage this profile. Reload the latest settings and check your fields.");
    revalidatePath(path);
    redirect(path + "/playground?revision=" + result.data);
  }

  // A09: Direct edits can publish profile copy immediately, so they run the same
  // policy gate as staged promotion.
  const gate = evaluatePromotionPolicyGate(toPromotionGateProfile(parsed.data));
  if (!gate.passed) {
    const reason = [...gate.profileIssues, ...gate.failedCases][0] ?? "Policy gate failed.";
    logger.warn("employee.direct_edit_policy_blocked", {
      organizationId: context.activeOrganization.id,
      employeeId,
      passedCases: gate.passedCases,
      totalCases: gate.totalCases,
      profileIssues: gate.profileIssues,
    });
    fail(path, `Changes blocked by policy gate (${gate.passedCases}/${gate.totalCases}): ${reason}`);
  }

  const documents = selectedDocuments(formData, parsed.data.knowledgeAccess, path);

  try {
    await saveEmployeeConfiguration(
      context.supabase, context.activeOrganization.id, parsed.data, documents, { employeeId, updatedAt },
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
        : "The employee settings could not be saved.",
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

  if (status.data === "active") {
    const current = await getEmployee(
      context.supabase,
      context.activeOrganization.id,
      employeeId,
    ).catch(() => null);
    if (!current) {
      fail(path, "The employee could not be verified before activation.");
    }
    const gate = evaluatePromotionPolicyGate(toPromotionGateProfile(current));
    if (!gate.passed) {
      const reason = [...gate.profileIssues, ...gate.failedCases][0] ?? "Policy gate failed.";
      logger.warn("employee.activation_policy_blocked", {
        organizationId: context.activeOrganization.id,
        employeeId,
        passedCases: gate.passedCases,
        totalCases: gate.totalCases,
        profileIssues: gate.profileIssues,
      });
      fail(path, `Activation blocked by policy gate (${gate.passedCases}/${gate.totalCases}): ${reason}`);
    }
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

export async function releaseEmployeeProfile(form: FormData) {
  const context = await requireOrganizationContext();
  const id = field(form, "employeeId");
  const revision = Number(field(form, "revision"));
  if (!canManageOrganization(context.role) || !employeeIdSchema.safeParse(id).success ||
      !Number.isSafeInteger(revision) || revision < 1 || field(form, "organizationId") !== context.activeOrganization.id) {
    fail("/employees", "Check your workspace and manager permissions.");
  }
  const path = "/employees/" + id;

  // A09: Require the deterministic 20-case policy gate and profile safety checks before promotion.
  const { data: revRow, error: revError } = await context.supabase
    .from("employee_revisions")
    .select("profile")
    .eq("organization_id", context.activeOrganization.id)
    .eq("employee_id", id)
    .eq("revision", revision)
    .maybeSingle();

  if (revError || !revRow?.profile) {
    fail(path, "The selected revision could not be verified.");
  }

  const parsedProfile = profileSchema.safeParse(revRow.profile);
  if (!parsedProfile.success) {
    fail(path, "The staged profile does not match the current schema.");
  }

  const gate = evaluatePromotionPolicyGate(parsedProfile.data);
  if (!gate.passed) {
    const reason = [...gate.profileIssues, ...gate.failedCases][0] ?? "Policy gate failed.";
    logger.warn("employee.promotion_policy_blocked", {
      organizationId: context.activeOrganization.id,
      employeeId: id,
      revision,
      passedCases: gate.passedCases,
      totalCases: gate.totalCases,
      profileIssues: gate.profileIssues,
    });
    fail(path, `Promotion blocked by policy gate (${gate.passedCases}/${gate.totalCases}): ${reason}`);
  }

  const { error } = await context.supabase.rpc("release_employee_profile", {
    p_org: context.activeOrganization.id, p_employee: id,
    p_revision: revision, p_stamp: field(form, "updatedAt"),
  });
  if (error) fail(path, error.code === "23514" ? "Test the staged version in the Playground and review a successful reply first." :
    "The profile changed or is unavailable. Reload the latest settings before trying again.");
  revalidatePath(path);
  revalidatePath("/employees");
  revalidatePath("/dashboard");
  redirect(path + "?saved=1");
}
