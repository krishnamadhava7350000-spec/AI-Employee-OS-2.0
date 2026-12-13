import { screenInput } from "@/lib/security/screen";

export const voiceOptions = ["default", "calm", "warm", "bright"] as const;
export type VoiceProfile = typeof voiceOptions[number];
export const voices = {
  default: { label: "Device default", rate: 1, pitch: 1 },
  calm: { label: "Calm · measured", rate: 0.88, pitch: 0.96 },
  warm: { label: "Warm · conversational", rate: 0.96, pitch: 1.06 },
  bright: { label: "Bright · lively", rate: 1.09, pitch: 1.1 },
};

export const fieldOptions = ["name", "phone", "email", "service", "course", "date", "time", "city"] as const;
export type CaptureField = typeof fieldOptions[number];
export const fields: Record<CaptureField, { label: string; type: string; pattern: RegExp }> = {
  name: { label: "Customer name", type: "Text", pattern: /\bnames?\b|పేరు/i },
  phone: { label: "Phone number", type: "Phone", pattern: /\b(phone|mobile|contact number|telephone)\b|ఫోన్|మొబైల్/i },
  email: { label: "Email address", type: "Email", pattern: /\be-?mails?\b|ఈమెయిల్/i },
  service: { label: "Requested service", type: "Text", pattern: /\bservices?\b|సేవ/i },
  course: { label: "Course of interest", type: "Text", pattern: /\bcourses?\b|కోర్సు/i },
  date: { label: "Preferred date", type: "Date", pattern: /\b(dates?|day)\b|తేదీ/i },
  time: { label: "Preferred time", type: "Time", pattern: /\btimes?\b|సమయం/i },
  city: { label: "City", type: "Text", pattern: /\bcity\b|నగరం/i },
};

export function captureInstructions(selected?: CaptureField[]) {
  if (!selected?.length) return "";
  const names = selected.map((f) => fields[f].label.toLowerCase()).join(", ");
  return "\nOptional information for this task: " + names + ". Ask only when necessary, one question at a time. Ask permission before collecting contact details. Respect refusal and do not imply that data was saved.";
}

const languages: [string, RegExp][] = [
  ["en-IN", /\benglish\b|ఇంగ్లీష్|ఆంగ్లం/i], ["te-IN", /\btelugu\b|తెలుగు/i],
  ["hi-IN", /\bhindi\b|హిందీ/i], ["ta-IN", /\btamil\b|తమిళ/i],
  ["kn-IN", /\bkannada\b|కన్నడ/i], ["ml-IN", /\bmalayalam\b|మలయాళ/i],
  ["mr-IN", /\bmarathi\b|మరాఠీ/i],
];
const jobs = [
  { match: /appoint|booking|schedule|reservation|అపాయింట్|బుకింగ్/i,
    title: "Appointment receptionist", goal: "Help visitors request an appointment",
    script: "Clarify the appointment request. Check availability only through enabled tools. Never promise a slot without a verified booking.",
    question: "How can I help with your appointment?" },
  { match: /support|troubleshoot|complaint|refund|సపోర్ట్|సహాయం/i,
    title: "Support specialist", goal: "Help customers resolve issues",
    script: "Acknowledge the issue and suggest one verified next step. Offer human review for unresolved problems.",
    question: "What can I help you resolve?" },
  { match: /sales|salesperson|leads?|product|admissions?|అమ్మకాలు|అడ్మిషన్/i,
    title: "Sales advisor", goal: "Help visitors compare relevant options",
    script: "Ask what the visitor needs. Compare only documented options and verified prices. Never invent a discount.",
    question: "What would you like to explore?" },
  { match: /reception|front desk|రిసెప్ష/i, title: "Receptionist", goal: "Welcome visitors and route requests",
    script: "Find out what the visitor needs. Answer routine questions and offer a human handoff for other requests.",
    question: "How can I direct your enquiry?" },
];
const fallback = { title: "Customer assistant", goal: "Clarify the request and answer accurately",
  script: "Ask one clarifying question at a time. Offer a teammate review if the answer is unavailable.",
  question: "How can I help you today?" };

function requestedFields(brief: string) {
  const included = new Set<CaptureField>(), denied = new Set<CaptureField>();
  for (const clause of brief.split(/[.!?;\n]|\bbut\b/i)) {
    const negative = /\b(no|never|without|avoid|exclude|skip|do not|don't)\b|వద్దు/i.test(clause);
    const instruction = /\b(collect|gather|ask for|ask about|record|capture|request|take|obtain|fields?)\b/i.exec(clause);
    if (!negative && !instruction && !/అడగ|సేకరించ/.test(clause)) continue;
    const labels = instruction ? clause.slice(instruction.index + instruction[0].length) : clause;
    for (const option of fieldOptions) if (fields[option].pattern.test(labels)) (negative ? denied : included).add(option);
  }
  return fieldOptions.filter((field) => included.has(field) && !denied.has(field));
}

// Compile only known job concepts. Raw instructions never become a system
// prompt, and the return type carries no permissions or deployment options.
export function draftFromBrief(value: string) {
  const text = value.normalize("NFC").trim();
  if (text.length < 12 || text.length > 1200) throw Error("Describe the job in 12 to 1,200 characters.");
  if (screenInput(text).blocked || /password|passcode|\botps?\b|api[ _-]?key|card number|credit card|aadhaar|cvv|పాస్‌వర్డ్/i.test(text)) {
    throw Error("Describe the job without secrets, payment details or private identifiers.");
  }
  const job = jobs.find((item) => item.match.test(text)) ?? fallback;
  const given = /\b(?:named|called|name is|name:)\s+([\p{L}][\p{L}\p{M}'-]{1,39})(?=[\s,.!?;]|$)/iu.exec(text)?.[1];
  const name = given || "Mira";
  const voiceProfile: VoiceProfile = /calm|slow|gentle|శాంత/i.test(text) ? "calm"
    : /bright|upbeat|energetic/i.test(text) ? "bright" : "warm";
  const context = /\b(clinic|studio|school|hotel|salon|hospital|store|restaurant|agency|college)\b/i.exec(text)?.[1]?.toLowerCase();
  const requested = languages.map(([code, pattern]) => ({ code, index: text.search(pattern) }))
    .filter((entry) => entry.index >= 0).sort((a,b) => a.index - b.index).map(({ code }) => code);
  return {
    name, roleTitle: job.title,
    persona: `You are a ${job.title.toLowerCase()} for this ${context ?? "business"}. ${job.script} Rely on approved information and respect requests to stop.`,
    tone: { calm: "Calm and patient", bright: "Upbeat and clear", warm: "Warm and conversational" }[voiceProfile],
    languages: requested.length ? requested : [/[\u0C00-\u0C7F]/.test(text) ? "te-IN" : "en-IN"],
    goals: [job.goal, "Ask before taking action and report only verified outcomes"],
    greeting: `Hello, I’m ${name}, the AI assistant. ${job.question}`,
    voiceProfile, captureFields: requestedFields(text),
  };
}
export type BriefDraft = ReturnType<typeof draftFromBrief>;
