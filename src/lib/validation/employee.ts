import { fieldOptions, voiceOptions } from "@/lib/employee-brief";
import { z } from "zod";
import { TOOL_NAMES } from "@/lib/brain/tool-names";

export const employeeStatusSchema = z.enum([
  "draft",
  "active",
  "paused",
  "archived",
]);
export type EmployeeStatus = z.infer<typeof employeeStatusSchema>;

export const knowledgeAccessSchema = z.enum(["all", "selected", "none"]);
export type KnowledgeAccess = z.infer<typeof knowledgeAccessSchema>;

const languageSchema = z
  .string()
  .trim()
  .min(2)
  .max(10)
  .regex(
    /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/,
    "Use a language tag like en or pt-BR",
  );

const originSchema = z
  .string()
  .trim()
  .max(200)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        (url.protocol === "http:" || url.protocol === "https:") &&
        (url.pathname === "/" || url.pathname === "") &&
        !url.search &&
        !url.hash
      );
    } catch {
      return false;
    }
  }, "Enter an origin like https://example.com")
  .transform((value) => new URL(value).origin);

const listFromText = z
  .string()
  .max(2000)
  .transform((value) =>
    value
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean),
  );

const checkbox = z.preprocess(
  (value) => value === "on" || value === "true" || value === true,
  z.boolean(),
);

export const employeeFormSchema = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters").max(80),
  roleTitle: z
    .string()
    .trim()
    .min(2, "Use at least 2 characters")
    .max(80),
  persona: z
    .string()
    .trim()
    .min(10, "Describe the persona in at least 10 characters")
    .max(8000),
  tone: z.string().trim().min(2).max(80),
  languages: listFromText.pipe(z.array(languageSchema).min(1).max(8)),
  goals: listFromText.pipe(
    z.array(z.string().min(3, "Goals need at least 3 characters").max(200)).max(10),
  ),
  voiceProfile: z.enum(voiceOptions).optional(),
  captureFields: z.array(z.enum(fieldOptions)).max(fieldOptions.length)
    .refine((values) => new Set(values).size === values.length, "Choose each field once").optional(),
  knowledgeAccess: knowledgeAccessSchema,
  allowedTools: z.array(z.enum(TOOL_NAMES)).max(TOOL_NAMES.length),
  greeting: z.string().trim().max(400).default(""),
  escalationMessage: z.string().trim().min(2).max(400),
  widgetEnabled: checkbox,
  allowedOrigins: listFromText.pipe(z.array(originSchema).max(20)),
});

export type EmployeeFormInput = z.infer<typeof employeeFormSchema>;

const TRANSITIONS: Record<EmployeeStatus, readonly EmployeeStatus[]> = {
  draft: ["active", "archived"],
  active: ["paused", "archived"],
  paused: ["active", "archived"],
  archived: [],
};

export function canTransitionEmployee(
  from: EmployeeStatus,
  to: EmployeeStatus,
): boolean {
  return from === to || TRANSITIONS[from].includes(to);
}

export const employeeIdSchema = z.string().uuid();
