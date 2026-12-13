import { expect, it } from "vitest";
import { exportEmployeeSpec, parseEmployeeSpec } from "@/lib/validation/employee-spec";

const doc = "11111111-1111-4111-8111-111111111111";
const form = () => {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    name: "Ari", roleTitle: "Guide", persona: "Answer only approved questions.", tone: "Gentle",
    languages: "en, te", goals: "Answer questions\nReview issues", knowledgeAccess: "selected",
    allowedTools: "request_human_handoff", greeting: "Hello", escalationMessage: "Please speak with a teammate",
    widgetEnabled: "on", allowedOrigins: "https://customer.example", documentIds: doc,
    employeeId: "not-transferable", organizationId: "not-transferable", apiKey: "not-transferable",
  })) data.set(key, value);
  return data;
};

it("round trips reviewable settings while excluding identity, metadata and credentials", () => {
  const raw = exportEmployeeSpec(form());
  expect(raw).not.toContain("not-transferable");
  expect(parseEmployeeSpec(raw, [doc])).toEqual({
    name: "Ari", roleTitle: "Guide", persona: "Answer only approved questions.", tone: "Gentle",
    languages: ["en", "te"], goals: ["Answer questions", "Review issues"], knowledgeAccess: "selected",
    allowedTools: ["request_human_handoff"], greeting: "Hello", escalationMessage: "Please speak with a teammate",
    widgetEnabled: true, allowedOrigins: ["https://customer.example"], selectedDocumentIds: [doc],
  });
});

it("refuses unknown document references, unexpected settings, unknown versions and credential patterns", () => {
  const raw = exportEmployeeSpec(form());
  expect(() => parseEmployeeSpec(raw, [])).toThrow(/document/i);
  const value = JSON.parse(raw);
  expect(() => parseEmployeeSpec(JSON.stringify({ ...value, version: 2 }), [doc])).toThrow();
  value.settings.secret = "fixture";
  expect(() => parseEmployeeSpec(JSON.stringify(value), [doc])).toThrow();
  const unsafe = form();
  unsafe.set("persona", "Support operator password: synthetic");
  expect(() => exportEmployeeSpec(unsafe)).toThrow(/credentials/);
});

it("round-trips the speaking style and selected fields while rejecting unsupported choices", () => {
  const data = form();
  data.set("voiceProfile", "bright");
  data.append("captureFields", "date");
  const raw = exportEmployeeSpec(data);
  expect(parseEmployeeSpec(raw, [doc])).toMatchObject({ voiceProfile: "bright", captureFields: ["date"] });
  const invalid = JSON.parse(raw);
  invalid.settings.captureFields.push("password");
  expect(() => parseEmployeeSpec(JSON.stringify(invalid), [doc])).toThrow();
});
