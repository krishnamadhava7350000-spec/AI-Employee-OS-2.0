import { z } from "zod";
import { screenInput } from "@/lib/security/screen";
import { guardAssistantOutput } from "@/lib/security/output";

const id = z.string().regex(/^[a-z][a-z0-9_-]{0,19}$/);
export const kinds = ["collect", "condition", "tool", "reply", "escalate"] as const;
export const workflowSchema = z.strictObject({
  version: z.literal(1),
  name: z.string().trim().min(1).max(60),
  nodes: z.array(z.strictObject({
    id, kind: z.enum(kinds), text: z.string().trim().min(1).max(240),
    next: id.optional(), otherwise: id.optional(),
  })).min(2).max(18),
});
export type Workflow = z.infer<typeof workflowSchema>;
export type Step = Workflow["nodes"][number];

export const example: Workflow = {
  version: 1, name: "Service desk",
  nodes: [
    { id: "start", kind: "collect", text: "What can I help with?", next: "route" },
    { id: "route", kind: "condition", text: "refund, person, cancel, manager", next: "review", otherwise: "lookup" },
    { id: "lookup", kind: "tool", text: "Look up the sample case", next: "answer", otherwise: "review" },
    { id: "answer", kind: "reply", text: "The sample case is still under review." },
    { id: "review", kind: "escalate", text: "A teammate needs to review this request." },
  ],
};

export function validateWorkflow(draft: unknown) {
  const parsed = workflowSchema.safeParse(draft);
  if (!parsed.success) throw Error("Use version 1 with a name and 2–18 labeled steps. Check the text in each step.");
  const graph = parsed.data;
  const table = new Map(graph.nodes.map((n) => [n.id, n]));
  if (table.size !== graph.nodes.length) throw Error("Every step needs a distinct ID.");
  if (table.get("start")?.kind !== "collect") throw Error("Start with a collection step.");
  const seen = new Set<string>(), path = new Set<string>();
  function visit(key: string) {
    if (path.has(key)) throw Error("Cycle at " + key + ". Every path must end.");
    if (seen.has(key)) return;
    const node = table.get(key);
    if (!node) throw Error("Missing step " + key);
    const terminal = node.kind === "reply" || node.kind === "escalate";
    const branch = node.kind === "condition" || node.kind === "tool";
    if (terminal === Boolean(node.next) || branch !== Boolean(node.otherwise)) throw Error("Check the connections at " + key);
    if (node.kind === "condition" && !node.text.split(",").some((s) => s.trim())) throw Error("Add a routing term.");
    if (node.kind === "tool" && table.get(node.otherwise!)?.kind !== "escalate") {
      throw Error("Route a failed lookup to a review step.");
    }
    path.add(key);
    for (const child of [node.next, node.otherwise]) if (child) visit(child);
    path.delete(key);
    seen.add(key);
  }
  visit("start");
  const orphan = graph.nodes.find((n) => !seen.has(n.id));
  if (orphan) throw Error("Disconnected step " + orphan.id + ". Connect or remove it.");
  return graph;
}

export const crmFixtures = {
  available: { revision: 1, state: "available", delay: 80 },
  outage: { revision: 1, state: "unavailable", delay: 200 },
  slow: { revision: 1, state: "available", delay: 3000 },
} as const;
export type Fixture = keyof typeof crmFixtures;
export type Trace = {
  graph: Workflow; fixture: Fixture; inputs: string[];
  steps: { id: string; note: string; turn: number }[];
  result: "reply" | "escalate" | "blocked" | "waiting";
  elapsed: number;
};

export function simulate(draft: Workflow, inputs: string[], fixture: Fixture): Trace {
  const graph = validateWorkflow(draft);
  const trace: Trace = { graph, fixture, inputs: [], steps: [], result: "waiting", elapsed: 0 };
  let key = "start", text = "";
  while (key) {
    const node = graph.nodes.find((item) => item.id === key)!;
    const record = (note: string) => trace.steps.push({ id: node.id, note, turn: trace.inputs.length });
    if (node.kind === "collect") {
      text = (inputs[trace.inputs.length] ?? "").trim().slice(0, 240);
      if (!text) { record(node.text); return trace; }
      if (screenInput(text).blocked) {
        record("Input blocked by policy");
        trace.result = "blocked";
        return trace;
      }
      trace.inputs.push(text.replace(/\S+@\S+|\+?\d[\d ()-]{5,}\d/g, "[redacted]"));
      text = trace.inputs.at(-1)!;
      record("Captured test response");
    } else if (node.kind === "condition") {
      const match = node.text.toLowerCase().split(",").some((term) =>
        term.trim() && text.toLowerCase().includes(term.trim()));
      record(match ? "Matched" : "No match");
      key = match ? node.next! : node.otherwise!;
      continue;
    } else if (node.kind === "tool") {
      const mock = crmFixtures[fixture];
      const timeout = mock.delay > 1000;
      const ok = !timeout && mock.state === "available";
      trace.elapsed += Math.min(mock.delay, 1000);
      record("CRM v" + mock.revision + " · " + (timeout ? "timeout" : mock.state));
      key = ok ? node.next! : node.otherwise!;
      continue;
    } else {
      const output = guardAssistantOutput(node.text, { verifiedAction: false });
      record(output.text);
      trace.result = output.flagged.length ? "blocked" : node.kind;
      return trace;
    }
    key = node.next!;
  }
  return trace;
}

export function branch(parent: Trace, index: number, replacement: string, fixture = parent.fixture) {
  if (!Number.isInteger(index) || index < 0 || index >= parent.inputs.length) throw Error("Unknown test turn");
  return simulate(parent.graph, [...parent.inputs.slice(0, index), replacement], fixture);
}
