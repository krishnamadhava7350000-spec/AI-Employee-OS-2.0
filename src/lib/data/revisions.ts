import "server-only";
import { z } from "zod";
import type { EmployeeRecord } from "./employees";
import { fieldOptions, voiceOptions } from "@/lib/employee-brief";

export const profileSchema = z.object({
  name: z.string(),
  role_title: z.string(),
  persona: z.string(),
  tone: z.string(),
  greeting: z.string(),
  languages: z.array(z.string()),
  goals: z.array(z.string()),
  escalation_message: z.string(),
  voice_profile: z.enum(voiceOptions),
  capture_fields: z.array(z.enum(fieldOptions)),
});
export const revisionSchema = z.object({
  revision: z.number().int().positive(),
  trial: z.boolean(),
  profile: profileSchema,
});
export type ProfileRevision = z.infer<typeof revisionSchema>;

// A snapshot can affect presentation and instructions only. Scope, tools, status,
// tenant and public access are always taken from the current employee.
export function applyProfileRevision(employee: EmployeeRecord, revision?: ProfileRevision): EmployeeRecord {
  if (!revision) return employee;
  const profile = revision.profile;
  return {
    ...employee,
    name: profile.name,
    roleTitle: profile.role_title,
    persona: profile.persona,
    tone: profile.tone,
    languages: profile.languages,
    goals: profile.goals,
    greeting: profile.greeting,
    escalationMessage: profile.escalation_message,
    voiceProfile: profile.voice_profile,
    captureFields: profile.capture_fields,
    allowedTools: revision.trial ? [] : employee.allowedTools,
  };
}
