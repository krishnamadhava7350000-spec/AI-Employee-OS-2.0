import "server-only";
import type { CaptureField, VoiceProfile } from "@/lib/employee-brief";
import { readInventory } from "./pages";

import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/errors";
import {
  canTransitionEmployee,
  employeeIdSchema,
  type EmployeeFormInput,
  type EmployeeStatus,
  type KnowledgeAccess,
} from "@/lib/validation/employee";

export type EmployeeRecord = {
  id: string;
  organizationId: string;
  publicId: string;
  voiceProfile?: VoiceProfile;
  captureFields?: CaptureField[];
  name: string;
  roleTitle: string;
  persona: string;
  tone: string;
  languages: string[];
  goals: string[];
  status: EmployeeStatus;
  knowledgeAccess: KnowledgeAccess;
  allowedTools: string[];
  greeting: string;
  escalationMessage: string;
  widgetEnabled: boolean;
  allowedOrigins: string[];
  createdAt: string;
  updatedAt: string;
};

type EmployeeRow = {
  id: string;
  organization_id: string;
  public_id: string;
  voice_profile: VoiceProfile;
  capture_fields: CaptureField[];
  name: string;
  role_title: string;
  persona: string;
  tone: string;
  languages: string[] | null;
  goals: string[] | null;
  status: string;
  knowledge_access: string;
  allowed_tools: string[] | null;
  greeting: string;
  escalation_message: string;
  widget_enabled: boolean;
  allowed_origins: string[] | null;
  created_at: string;
  updated_at: string;
};

const EMPLOYEE_COLUMNS =
  "id, organization_id, public_id, voice_profile, capture_fields, name, role_title, persona, tone, languages, goals, status, knowledge_access, allowed_tools, greeting, escalation_message, widget_enabled, allowed_origins, created_at, updated_at";

function mapEmployee(row: EmployeeRow): EmployeeRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    publicId: row.public_id,
    voiceProfile: row.voice_profile,
    captureFields: row.capture_fields,
    name: row.name,
    roleTitle: row.role_title,
    persona: row.persona,
    tone: row.tone,
    languages: row.languages ?? ["en"],
    goals: row.goals ?? [],
    status: row.status as EmployeeStatus,
    knowledgeAccess: row.knowledge_access as KnowledgeAccess,
    allowedTools: row.allowed_tools ?? [],
    greeting: row.greeting,
    escalationMessage: row.escalation_message,
    widgetEnabled: row.widget_enabled,
    allowedOrigins: row.allowed_origins ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function dbError(
  message: string,
  error: unknown,
  code: "internal" | "forbidden" | "validation" = "internal",
  publicMessage?: string,
): AppError {
  return new AppError(code, message, { cause: error, publicMessage });
}

export async function listEmployeesPage(
  supabase: SupabaseClient, organizationId: string, page?: number,
) {
  const result = await readInventory(
    (from, to) => supabase.from("ai_employees").select(EMPLOYEE_COLUMNS, { count: "exact" })
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false }).order("id").range(from, to),
    (error) => dbError("Failed to load employees", error), page,
  );
  return { rows: (result.rows as unknown as EmployeeRow[]).map(mapEmployee), total: result.total };
}

export async function listEmployees(
  supabase: SupabaseClient, organizationId: string,
): Promise<EmployeeRecord[]> {
  return (await listEmployeesPage(supabase, organizationId)).rows;
}

export async function getEmployee(
  supabase: SupabaseClient,
  organizationId: string,
  employeeId: string,
): Promise<EmployeeRecord | null> {
  const { data, error } = await supabase
    .from("ai_employees")
    .select(EMPLOYEE_COLUMNS)
    .eq("organization_id", organizationId)
    .eq("id", employeeId)
    .maybeSingle();

  if (error) throw dbError("Failed to load employee", error);
  return data ? mapEmployee(data as unknown as EmployeeRow) : null;
}

export async function getEmployeeByPublicId(
  supabase: SupabaseClient,
  publicId: string,
): Promise<EmployeeRecord | null> {
  if (!employeeIdSchema.safeParse(publicId).success) return null;

  const { data, error } = await supabase
    .from("ai_employees")
    .select(EMPLOYEE_COLUMNS)
    .eq("public_id", publicId)
    .maybeSingle();

  if (error) throw dbError("Failed to load public employee", error);
  return data ? mapEmployee(data as unknown as EmployeeRow) : null;
}

export async function saveEmployeeConfiguration(
  supabase: SupabaseClient,
  organizationId: string,
  input: EmployeeFormInput,
  documentIds: string[],
  edit?: { employeeId: string; updatedAt: string },
): Promise<string> {
  const { data, error } = await supabase.rpc("save_employee_configuration", {
    p_organization: organizationId,
    p_employee: edit?.employeeId ?? null,
    p_updated_at: edit?.updatedAt ?? null,
    p_fields: {
      name: input.name,
      role_title: input.roleTitle,
      voice_profile: input.voiceProfile,
      capture_fields: input.captureFields,
      persona: input.persona,
      tone: input.tone,
      languages: input.languages,
      goals: input.goals,
      knowledge_access: input.knowledgeAccess,
      allowed_tools: input.allowedTools,
      greeting: input.greeting || "Hi — how can I help today?",
      escalation_message: input.escalationMessage,
      widget_enabled: input.widgetEnabled,
      allowed_origins: input.allowedOrigins,
    },
    p_documents: documentIds,
  });
  if (error?.code === "40001") {
    throw new AppError("conflict", "Employee edit is stale", {
      publicMessage: "This employee changed while you were editing. Review the latest settings and try again.",
    });
  }
  if (error?.code === "23503") {
    throw dbError("Selected knowledge is unavailable", error, "validation",
      "A selected document is no longer available. Review the selection and try again.");
  }
  if (error || typeof data !== "string") throw dbError("Failed to save employee configuration", error);
  return data;
}

export async function setEmployeeStatus(
  supabase: SupabaseClient,
  organizationId: string,
  employeeId: string,
  status: EmployeeStatus,
): Promise<void> {
  const current = await getEmployee(supabase, organizationId, employeeId);
  if (!current) throw new AppError("not_found", "Employee not found");

  if (!canTransitionEmployee(current.status, status)) {
    throw new AppError(
      "validation",
      `Invalid employee status transition ${current.status} -> ${status}`,
      { publicMessage: "That lifecycle change is not allowed." },
    );
  }

  const { data, error } = await supabase
    .from("ai_employees")
    .update({ status })
    .eq("organization_id", organizationId)
    .eq("id", employeeId)
    .select("id")
    .maybeSingle();

  if (error) throw dbError("Failed to update employee status", error);
  if (!data?.id) {
    throw new AppError("not_found", "Employee not found or not permitted");
  }
}

export async function deleteEmployee(
  supabase: SupabaseClient,
  organizationId: string,
  employeeId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("ai_employees")
    .delete()
    .eq("status", "archived")
    .eq("organization_id", organizationId)
    .eq("id", employeeId)
    .select("id")
    .maybeSingle();

  if (error?.code === "23503") {
    throw new AppError("conflict", "Employee has retained records", {
      publicMessage: "This employee has retained activity and must stay archived.",
    });
  }
  if (error) throw dbError("Failed to delete employee", error);
  if (!data?.id) {
    throw new AppError("not_found", "Employee not found or not permitted");
  }
}
