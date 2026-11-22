import "server-only";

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
  "id, organization_id, public_id, name, role_title, persona, tone, languages, goals, status, knowledge_access, allowed_tools, greeting, escalation_message, widget_enabled, allowed_origins, created_at, updated_at";

function mapEmployee(row: EmployeeRow): EmployeeRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    publicId: row.public_id,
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

export async function listEmployees(
  supabase: SupabaseClient,
  organizationId: string,
): Promise<EmployeeRecord[]> {
  const { data, error } = await supabase
    .from("ai_employees")
    .select(EMPLOYEE_COLUMNS)
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false });

  if (error) throw dbError("Failed to load employees", error);
  return ((data ?? []) as unknown as EmployeeRow[]).map(mapEmployee);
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

export async function createEmployee(
  supabase: SupabaseClient,
  organizationId: string,
  input: EmployeeFormInput,
): Promise<string> {
  const { data, error } = await supabase
    .from("ai_employees")
    .insert({
      organization_id: organizationId,
      name: input.name,
      role_title: input.roleTitle,
      persona: input.persona,
      tone: input.tone,
      languages: input.languages,
      goals: input.goals,
      status: "draft",
      knowledge_access: input.knowledgeAccess,
      allowed_tools: input.allowedTools,
      greeting: input.greeting || "Hi — how can I help today?",
      escalation_message: input.escalationMessage,
      widget_enabled: input.widgetEnabled,
      allowed_origins: input.allowedOrigins,
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "42501") {
      throw dbError("Not allowed to create employee", error, "forbidden");
    }
    throw dbError("Failed to create employee", error);
  }

  return String(data.id);
}

export async function updateEmployee(
  supabase: SupabaseClient,
  organizationId: string,
  employeeId: string,
  input: EmployeeFormInput,
  status?: EmployeeStatus,
): Promise<void> {
  if (status) {
    const current = await getEmployee(supabase, organizationId, employeeId);
    if (!current) throw new AppError("not_found", "Employee not found");
    if (!canTransitionEmployee(current.status, status)) {
      throw new AppError(
        "validation",
        `Invalid employee status transition ${current.status} -> ${status}`,
        { publicMessage: "That lifecycle change is not allowed." },
      );
    }
  }

  const { data, error } = await supabase
    .from("ai_employees")
    .update({
      name: input.name,
      role_title: input.roleTitle,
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
      ...(status ? { status } : {}),
    })
    .eq("organization_id", organizationId)
    .eq("id", employeeId)
    .select("id")
    .maybeSingle();

  if (error) {
    if (error.code === "42501") {
      throw dbError("Not allowed to update employee", error, "forbidden");
    }
    if (error.code === "23514") {
      throw dbError("Employee failed a database constraint", error, "validation");
    }
    throw dbError("Failed to update employee", error);
  }
  if (!data?.id) {
    throw new AppError(
      "forbidden",
      "Update affected no rows (RLS denied or employee missing)",
    );
  }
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
    .eq("organization_id", organizationId)
    .eq("id", employeeId)
    .select("id")
    .maybeSingle();

  if (error) throw dbError("Failed to delete employee", error);
  if (!data?.id) {
    throw new AppError("not_found", "Employee not found or not permitted");
  }
}
