import { fields, fieldOptions, voices, voiceOptions, type VoiceProfile, type CaptureField } from "@/lib/employee-brief";
import { EmployeeExport } from "./employee-export";
import Link from "next/link";
import { SubmitButton } from "@/components/submit-button";
import { TOOL_HELP, TOOL_NAMES } from "@/lib/brain/tool-names";
import type {
  EmployeeStatus,
  KnowledgeAccess,
} from "@/lib/validation/employee";

export type EmployeeFormDefaults = {
  name: string;
  roleTitle: string;
  persona: string;
  tone: string;
  languages: string[];
  voiceProfile?: VoiceProfile;
  captureFields?: CaptureField[];
  goals: string[];
  knowledgeAccess: KnowledgeAccess;
  allowedTools: string[];
  greeting: string;
  escalationMessage: string;
  widgetEnabled: boolean;
  allowedOrigins: string[];
  selectedDocumentIds?: string[];
};

export function EmployeeForm({
  action,
  defaults,
  documents,
  employeeId,
  updatedAt,
  organizationId,
  profileKey,
  briefKey,
  canManage,
  submitLabel,
  readOnlyReason,
}: {
  action: (formData: FormData) => void | Promise<void>;
  defaults: EmployeeFormDefaults;
  documents: { id: string; title: string; status: string }[];
  employeeId?: string;
  updatedAt?: string;
  organizationId?: string;
  profileKey?: string;
  briefKey?: number;
  canManage: boolean;
  submitLabel: string;
  readOnlyReason?: string;
}) {
  const selected = new Set(defaults.selectedDocumentIds ?? []);

  return (
    <form action={action} className="space-y-4">
      {employeeId && (
        <input type="hidden" name="employeeId" value={employeeId} />
      )}
      {updatedAt && <input type="hidden" name="updatedAt" value={updatedAt} />}
      {organizationId && <input type="hidden" name="organizationId" value={organizationId} />}

      {readOnlyReason && (
        <div className="notice">
          <span className="badge shrink-0">Read only</span>
          <span>{readOnlyReason}</span>
        </div>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2 className="text-[13.5px] font-medium">Identity and voice</h2>
        </div>
        <div className="grid gap-5 p-5 sm:grid-cols-2">
          <div>
            <label className="field-label" htmlFor="name">
              Name
            </label>
            <input
              key={briefKey}
              id="name"
              name="name"
              className="input"
              defaultValue={defaults.name}
              minLength={2}
              maxLength={80}
              required
              disabled={!canManage}
            />
          </div>

          <div>
            <label className="field-label" htmlFor="roleTitle">
              Role
            </label>
            <input
              key={profileKey}
              id="roleTitle"
              name="roleTitle"
              className="input"
              defaultValue={defaults.roleTitle}
              minLength={2}
              maxLength={80}
              required
              disabled={!canManage}
            />
          </div>

          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="persona">
              Persona
            </label>
            <textarea
              key={profileKey}
              id="persona"
              name="persona"
              className="input min-h-[108px] resize-y"
              defaultValue={defaults.persona}
              minLength={10}
              maxLength={8000}
              required
              disabled={!canManage}
            />
            <p className="mt-2 text-[10.5px] leading-relaxed text-faint">
              How this employee speaks and what it cares about. Policy and
              authorization are enforced outside the prompt.
            </p>
          </div>

          <div>
            <label className="field-label" htmlFor="tone">
              Tone
            </label>
            <input
              key={profileKey}
              id="tone"
              name="tone"
              className="input"
              defaultValue={defaults.tone}
              minLength={2}
              maxLength={80}
              disabled={!canManage}
            />
          </div>

          <div>
            <label className="field-label" htmlFor="languages">
              Languages
            </label>
            <input
              key={briefKey}
              id="languages"
              name="languages"
              className="input"
              defaultValue={defaults.languages.join(", ")}
              placeholder="en, hi-IN, te-IN"
              disabled={!canManage}
            />
            <p className="mt-2 text-[10.5px] text-faint">
              Comma-separated tags, up to 8.
            </p>
          </div>

          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="voiceProfile">Playground voice style</label>
            <select className="input" key={briefKey} id="voiceProfile" name="voiceProfile"
              defaultValue={defaults.voiceProfile ?? "default"} disabled={!canManage}>
              {voiceOptions.map((id) => <option key={id} value={id}>{voices[id].label}</option>)}
            </select>
            <p className="mt-2 text-xs text-muted">Adjusts pitch and speed in the browser. Phone calls use separate voice settings.</p>
          </div>

          <fieldset key={"fields-" + briefKey} className="min-w-0 sm:col-span-2" disabled={!canManage}>
            <legend className="field-label">Details to ask for</legend>
            <p className="mb-3 text-xs text-muted">The script asks permission before requesting contact details. These choices guide the conversation and do not create a customer record.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {fieldOptions.map((id) => (
                <label key={id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="captureFields" value={id} defaultChecked={defaults.captureFields?.includes(id)} />
                  <span>{fields[id].label} <span className="text-xs text-muted">· {fields[id].type}</span></span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="goals">
              Goals
            </label>
            <textarea
              key={profileKey}
              id="goals"
              name="goals"
              className="input min-h-[92px] resize-y"
              defaultValue={defaults.goals.join("\n")}
              placeholder={"Answer product questions\nCapture qualified leads\nEscalate billing issues"}
              disabled={!canManage}
            />
            <p className="mt-2 text-[10.5px] text-faint">
              One goal per line, up to 10. These guide responses but cannot grant
              permissions.
            </p>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2 className="text-[13.5px] font-medium">Knowledge and tools</h2>
        </div>
        <div className="space-y-5 p-5">
          <div>
            <label className="field-label" htmlFor="knowledgeAccess">
              Knowledge access
            </label>
            <select
              id="knowledgeAccess"
              name="knowledgeAccess"
              className="input"
              defaultValue={defaults.knowledgeAccess}
              disabled={!canManage}
            >
              <option value="all">All ready documents</option>
              <option value="selected">Only selected documents</option>
              <option value="none">No knowledge</option>
            </select>
          </div>

          <div>
            <p className="field-label">Selected documents</p>
            {documents.length === 0 ? (
              <p className="text-[11.5px] leading-relaxed text-faint">
                No knowledge documents yet.{" "}
                <Link href="/knowledge" className="text-accent hover:underline">
                  Add approved knowledge
                </Link>{" "}
                first. Selection only applies when access is “selected”.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {documents.map((document) => (
                  <label
                    key={document.id}
                    className="flex items-start gap-2.5 rounded-lg border border-line bg-field px-3 py-2.5 text-[12px]"
                  >
                    <input
                      type="checkbox"
                      name="documentIds"
                      value={document.id}
                      defaultChecked={selected.has(document.id)}
                      disabled={!canManage}
                      className="mt-0.5 accent-[var(--color-accent)]"
                    />
                    <span className="min-w-0">
                      <span className="block truncate">{document.title}</span>
                      <span className="mt-0.5 block font-mono text-[9px] uppercase tracking-[0.08em] text-faint">
                        {document.status}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div>
            <p className="field-label">Allowed tools</p>
            <div className="space-y-2">
              {TOOL_NAMES.map((tool) => (
                <label
                  key={tool}
                  className="flex items-start gap-2.5 rounded-lg border border-line bg-field px-3 py-2.5 text-[12px]"
                >
                  <input
                    type="checkbox"
                    name="allowedTools"
                    value={tool}
                    defaultChecked={defaults.allowedTools.includes(tool)}
                    disabled={!canManage}
                    className="mt-0.5 accent-[var(--color-accent)]"
                  />
                  <span>
                    <span className="block font-mono text-[10.5px]">
                      {tool}
                    </span>
                    <span className="mt-0.5 block text-[10.5px] text-faint">
                      {TOOL_HELP[tool]}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2 className="text-[13.5px] font-medium">Customer surface</h2>
        </div>
        <div className="grid gap-5 p-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="greeting">
              Greeting
            </label>
            <input
              key={profileKey}
              id="greeting"
              name="greeting"
              className="input"
              defaultValue={defaults.greeting}
              maxLength={400}
              disabled={!canManage}
            />
          </div>

          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="escalationMessage">
              Escalation message
            </label>
            <input
              id="escalationMessage"
              name="escalationMessage"
              className="input"
              defaultValue={defaults.escalationMessage}
              maxLength={400}
              disabled={!canManage}
            />
          </div>

          <div className="sm:col-span-2">
            <label className="flex items-center gap-2.5 text-[12.5px]">
              <input
                type="checkbox"
                name="widgetEnabled"
                defaultChecked={defaults.widgetEnabled}
                disabled={!canManage}
                className="accent-[var(--color-accent)]"
              />
              Enable the embeddable widget snippet
            </label>
          </div>

          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="allowedOrigins">
              Allowed origins
            </label>
            <textarea
              id="allowedOrigins"
              name="allowedOrigins"
              className="input min-h-[84px] resize-y font-mono text-[12px]"
              defaultValue={defaults.allowedOrigins.join("\n")}
              placeholder={"https://www.example.com\nhttps://example.com"}
              disabled={!canManage}
            />
            <p className="mt-2 text-[10.5px] leading-relaxed text-faint">
              One origin per line. Same-origin chat is always allowed; any other
              site must be listed here before it can start a session.
            </p>
          </div>
        </div>
      </section>

      {canManage && (
        <div className="flex flex-wrap justify-between gap-3">
          {employeeId && <p className="w-full text-xs text-muted">Staging saves a private copy of the profile and script only. Unsaved access and widget edits are discarded. Save changes applies edits immediately after the policy gate passes.</p>}
          <EmployeeExport />
          {employeeId && <button type="submit" name="intent" value="trial" className="btn btn-ghost btn-sm">
            Stage profile for testing
          </button>}
          <SubmitButton
            className="btn btn-primary btn-sm"
            pendingLabel="Saving…"
          >
            {submitLabel}
          </SubmitButton>
        </div>
      )}
    </form>
  );
}

export function statusBadgeClass(status: EmployeeStatus): string {
  if (status === "active") return "badge badge-accent";
  if (status === "paused") return "badge badge-warn";
  return "badge";
}
