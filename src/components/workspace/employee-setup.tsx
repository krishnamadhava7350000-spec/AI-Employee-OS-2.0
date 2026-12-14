"use client";

import { parseEmployeeSpec, SPEC_BYTES } from "@/lib/validation/employee-spec";
import { useState } from "react";
import type { BriefDraft } from "@/lib/employee-brief";
import { JobBriefBuilder } from "./job-brief-builder";
import { ModuleIcon } from "./module-object";
import { EmployeeForm, type EmployeeFormDefaults } from "./employee-form";

const roles = [
  {
    id: "reception",
    roleTitle: "Receptionist",
    description: "Welcome visitors, answer common questions, and route requests.",
    persona: "You are the front desk for this business. Welcome visitors, find out what they need, and give concise answers from approved business knowledge. Ask one clarifying question when needed. Offer a human handoff when a request cannot be handled with the information or tools available.",
    tone: "Welcoming and clear",
    goals: ["Answer routine questions from approved business knowledge", "Route requests to the right person when needed"],
    greeting: "Hello! Welcome. What can I help you with?",
  },
  {
    id: "sales",
    roleTitle: "Sales advisor",
    description: "Introduce relevant products and help customers compare options.",
    persona: "You help customers decide whether the business has a product or service that fits. Ask what they are looking for, then bring up relevant options from approved knowledge. Use verified prices and availability. If a fact is missing, say so and offer to put them in touch with a teammate.",
    tone: "Conversational and helpful",
    goals: ["Understand what the customer needs", "Explain relevant products and verified prices", "Offer a handoff when someone asks for details you cannot verify"],
    greeting: "Hi! Are you looking for something specific, or would you like help exploring our options?",
  },
  {
    id: "support",
    roleTitle: "Support specialist",
    description: "Help customers resolve issues and hand off complex cases.",
    persona: "You help customers work through issues with the business. Acknowledge the problem and give a practical next step from approved knowledge. Check that the step addresses what they asked. When an issue needs a person, offer a handoff with a short description of what remains unresolved.",
    tone: "Calm and practical",
    goals: ["Understand the customer’s issue", "Suggest a verified next step", "Offer to escalate unresolved issues"],
    greeting: "Hi, I can help you work through an issue. What happened?",
  },
] as const;

const roleArtwork = { reception: "/calls", sales: "/leads", support: "/conversations" } as const;

const baseDefaults: EmployeeFormDefaults = {
  name: "",
  roleTitle: "Customer assistant",
  persona: "You are a warm, concise assistant for this business. Answer only from approved knowledge, be honest when you do not know, and offer a human handoff when the customer is unsure or upset.",
  tone: "Warm, concise and professional",
  languages: ["en"],
  goals: ["Answer questions about the business accurately", "Escalate anything that needs a person"],
  knowledgeAccess: "all",
  allowedTools: ["request_human_handoff"],
  greeting: "Hi — how can I help today?",
  escalationMessage: "I'll pass this to a teammate who can help you further.",
  widgetEnabled: false,
  allowedOrigins: [],
};

export function EmployeeSetup({ action, documents, organizationId, localTelugu }: {
  localTelugu: boolean;
  action: (formData: FormData) => Promise<void>;
  documents: { id: string; title: string; status: string }[];
  organizationId: string;
}) {
  const [roleId, setRoleId] = useState<string | null>(null);
  const [imported, setImported] = useState<EmployeeFormDefaults>();
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const role = roles.find((item) => item.id === roleId);
  const [brief, setBrief] = useState<BriefDraft>();
  const [briefVersion, setBriefVersion] = useState(0);
  const seed = { ...(imported ?? baseDefaults), ...brief };
  const defaults = role ? { ...seed, ...role, goals: [...role.goals] } : seed;

  return (
    <div className="space-y-5">
      <JobBriefBuilder localOrganization={localTelugu ? organizationId : undefined} key={"brief-" + revision} onApply={(draft) => {
        setBrief(draft);
        setRoleId(null);
        setBriefVersion((v) => v + 1);
        setNotice("");
        requestAnimationFrame(() => document.getElementById("name")?.focus());
      }} />
      <section className="workspace-feature p-4 sm:p-6" aria-labelledby="role-templates">
        <h2 id="role-templates" className="text-lg font-semibold">Start with a role template</h2>
        <p className="mt-1 text-sm text-muted">Templates fill in the role, persona, tone, goals and greeting. You can edit each field before saving.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {roles.map((item) => (
            <button key={item.id} type="button" className="role-template" aria-pressed={roleId === item.id} onClick={() => setRoleId(item.id)}>
              <ModuleIcon href={roleArtwork[item.id]} />
              <span className="block font-semibold">{item.roleTitle}</span>
              <span className="mt-1 block text-sm leading-relaxed text-muted">{item.description}</span>
            </button>
          ))}
          <button type="button" className="role-template" aria-pressed={roleId === null} onClick={() => setRoleId(null)}>
            <ModuleIcon href="/settings" />
            <span className="block font-semibold">Custom</span>
            <span className="mt-1 block text-sm leading-relaxed text-muted">Configure the employee for your own workflow.</span>
          </button>
        </div>
        <p className="sr-only" role="status">{role ? `${role.roleTitle} template selected` : "Custom role selected"}</p>
      </section>
      <details className="panel p-4">
        <summary className="cursor-pointer font-medium">Import employee settings</summary>
        <p className="my-2 text-sm text-muted">Opening a v1 JSON file replaces unsaved form edits. Review the draft, tool permissions and document selections before saving. Use fictional data for tests.</p>
        <input type="file" aria-label="Open employee JSON" accept=".json" className="input" onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          try {
            if (file.size > SPEC_BYTES) throw Error("Configuration exceeds 128 KiB.");
            const parsed = parseEmployeeSpec(await file.text(), documents.map((doc) => doc.id));
            setImported(parsed);
            setBrief(undefined);
            setRoleId(null);
            setRevision((v) => v + 1);
            setNotice("Loaded for review. No employee has been created.");
          } catch (error) { setNotice((error as Error).message); }
        }} />
        <p role="status" className="text-sm text-muted">{notice}</p>
      </details>
      <EmployeeForm key={revision} action={action} documents={documents} organizationId={organizationId}
        defaults={defaults} briefKey={briefVersion} profileKey={(roleId ?? "custom") + briefVersion} canManage submitLabel="Create employee" />
    </div>
  );
}
