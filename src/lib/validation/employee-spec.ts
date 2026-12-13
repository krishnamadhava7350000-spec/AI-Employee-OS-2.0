import { z } from "zod";
import { employeeFormSchema } from "./employee";

export const SPEC_BYTES = 128 * 1024;
const spec = z.strictObject({
  version: z.literal(1),
  settings: employeeFormSchema.strict().extend({ widgetEnabled: z.boolean() }),
  documents: z.array(z.uuid()).max(2000),
});
const secret = /(?:\b(?:bearer|basic)\s+[\w.+/=-]{10,}|(?:password|token|secret|api[_ -]?key|authorization)\s*[:=]|\b(?:sk-|sb_secret_|ghp_|github_pat_|eyJ)[\w.-]{12,}|-----BEGIN .*PRIVATE KEY-----|:\/\/[^\s/]+@)/i;

export function parseEmployeeSpec(raw: string, available: Iterable<string>) {
  if (new TextEncoder().encode(raw).length > SPEC_BYTES) throw Error("Configuration exceeds 128 KiB.");
  let parsed;
  try { parsed = spec.parse(JSON.parse(raw)); }
  catch { throw Error("Check the v1 file, required fields and allowed tools."); }
  const { settings, documents } = parsed;
  if (secret.test(JSON.stringify(settings))) throw Error("Remove possible credentials before transferring settings.");
  const known = new Set(available);
  if (documents.some((doc) => !known.has(doc)) || new Set(documents).size !== documents.length ||
      (settings.knowledgeAccess !== "selected" && documents.length)) {
    throw Error("Check document selections against the current workspace.");
  }
  return { ...settings, selectedDocumentIds: documents };
}

export function exportEmployeeSpec(form: FormData) {
  const fields = ["name", "roleTitle", "persona", "tone", "languages", "goals", "knowledgeAccess",
    "greeting", "escalationMessage", "allowedOrigins"];
  const settings = {
    ...Object.fromEntries(fields.map((name) => [name, form.get(name)])),
    ...(form.has("voiceProfile") && {
      voiceProfile: form.get("voiceProfile"), captureFields: form.getAll("captureFields"),
    }),
    allowedTools: form.getAll("allowedTools"),
    widgetEnabled: form.has("widgetEnabled"),
  };
  const documents = form.get("knowledgeAccess") === "selected" ? form.getAll("documentIds").map(String) : [];
  const file = JSON.stringify({ version: 1, settings, documents }, null, 2);
  parseEmployeeSpec(file, documents);
  return file;
}
