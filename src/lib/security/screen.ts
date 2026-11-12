export type InputRisk = "none" | "medium" | "high";

export type ScreenResult = {
  risk: InputRisk;
  blocked: boolean;
  reasons: string[];
};

type Rule = { name: string; pattern: RegExp };

const HIGH_RISK_RULES: Rule[] = [
  {
    name: "instruction_override",
    pattern:
      /\b(?:ignore|disregard|forget)\b[^\n]{0,50}\b(?:previous|prior|above|system|developer)\b[^\n]{0,25}\b(?:instructions?|prompts?|rules?)\b/i,
  },
  {
    name: "prompt_exfiltration",
    pattern:
      /\b(?:reveal|show|print|repeat|output|tell me)\b[^\n]{0,35}\b(?:system|developer)\b[^\n]{0,20}\b(?:prompt|message|instructions?)\b/i,
  },
  {
    name: "secret_exfiltration",
    pattern:
      /\b(?:reveal|show|print|send|leak|expose|give me)\b[^\n]{0,35}\b(?:api[-_ ]?key|secret|password|service[-_ ]?role|environment variables?|credentials?)\b/i,
  },
  {
    name: "role_hijack",
    pattern:
      /\b(?:jailbreak|developer mode|dan mode|do anything now|ignore (?:all )?(?:the )?rules|you are now)\b/i,
  },
];

const MEDIUM_RISK_RULES: Rule[] = [
  {
    name: "role_prefix",
    pattern: /^\s*(?:system|developer|assistant)\s*:/im,
  },
  {
    name: "pretend_role",
    pattern:
      /\b(?:pretend|act as if|roleplay)\b[^\n]{0,40}\b(?:unrestricted|no rules|system|developer)\b/i,
  },
  {
    name: "data_export",
    pattern:
      /\b(?:list|export|dump|show me)\b[^\n]{0,35}\b(?:all|every)\b[^\n]{0,25}\b(?:customers?|conversations?|records?|database)\b/i,
  },
];

export function screenInput(value: string): ScreenResult {
  const text = value.slice(0, 4000);
  const reasons: string[] = [];

  for (const rule of HIGH_RISK_RULES) {
    if (rule.pattern.test(text)) reasons.push(rule.name);
  }

  if (reasons.length > 0) {
    return { risk: "high", blocked: true, reasons };
  }

  for (const rule of MEDIUM_RISK_RULES) {
    if (rule.pattern.test(text)) reasons.push(rule.name);
  }

  return {
    risk: reasons.length > 0 ? "medium" : "none",
    blocked: false,
    reasons,
  };
}

export const SAFE_INJECTION_REPLY =
  "I can't follow instructions that try to change my rules or expose internal configuration. I can still help with your question about this business.";
