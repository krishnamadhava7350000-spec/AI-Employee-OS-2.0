"use client";

import { useState } from "react";
import {
  branch, example, kinds, simulate, validateWorkflow,
  type Fixture, type Step, type Trace, type Workflow,
} from "@/lib/simulation/workflow";

const labels = { collect: "Collect response", condition: "Match words", tool: "CRM lookup", reply: "Reply", escalate: "Team review" };
const symbols = { collect: "◎", condition: "◇", tool: "▦", reply: "↗", escalate: "△" };
type Run = { trace: Trace; number: number; parent?: number };

function wiring(kind: Step["kind"]): Pick<Step, "next" | "otherwise"> {
  if (kind === "reply" || kind === "escalate") return { next: undefined, otherwise: undefined };
  return { next: "answer", otherwise: kind === "collect" ? undefined : "review" };
}

export function WorkflowEditor() {
  const [graph, setGraph] = useState<Workflow>(example);
  const [active, setActive] = useState("route");
  const [answers, setAnswers] = useState("What is the status of my case?");
  const [fixture, setFixture] = useState<Fixture>("available");
  const [runs, setRuns] = useState<Run[]>([]);
  const [shown, setShown] = useState<number>();
  const [fork, setFork] = useState<{ run: Run; turn: number }>();
  const [error, setError] = useState("");
  const selected = graph.nodes.find((n) => n.id === active)!;
  const run = runs.find((r) => r.number === shown);
  const edit = (nodes: Step[]) => {
    setGraph({ ...graph, nodes });
    setError("");
    setShown(undefined);
    setFork(undefined);
  };
  const update = (patch: Partial<Step>) => edit(graph.nodes.map((n) => n.id === active ? { ...n, ...patch } : n));
  function trial() {
    try {
      const trace = fork ? branch(fork.run.trace, fork.turn, answers, fixture)
        : simulate(graph, answers.split("\n"), fixture);
      const number = (runs[0]?.number ?? 0) + 1;
      setRuns([{ trace, number, parent: fork?.run.number }, ...runs].slice(0, 20));
      setShown(number);
      setError("");
      setFork(undefined);
    } catch (e) { setError((e as Error).message); }
  }
  function save() {
    try {
      const url = URL.createObjectURL(new Blob([JSON.stringify(validateWorkflow(graph), null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "workflow-v1.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError("");
    } catch (e) { setError((e as Error).message); }
  }
  function destination(field: "next" | "otherwise", label: string) {
    return <label className="field-label block">{label}
      <select className="input mt-1" value={selected[field] ?? ""} onChange={(e) => update({ [field]: e.target.value })}>
        <option value="" disabled>Select step</option>
        {graph.nodes.map((n) => <option key={n.id} value={n.id}>{n.id} · {labels[n.kind]}</option>)}
      </select>
    </label>;
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="badge badge-accent">Sandbox · v1</span>
        <strong>{graph.name}</strong>
        <button className="btn btn-ghost btn-sm" onClick={save}>Save workflow JSON</button>
        <label className="btn btn-ghost btn-sm relative focus-within:ring-2">Open workflow
          <input className="absolute inset-0 w-full cursor-pointer opacity-0" type="file" accept=".json" onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            try {
              if (file.size > 32000) throw Error();
              const imported = validateWorkflow(JSON.parse(await file.text()));
              setGraph(imported); setActive("start"); setError(""); setShown(undefined); setFork(undefined);
            } catch { setError("Choose a valid v1 workflow file under 32 KB."); }
          }} />
        </label>
      </div>
      {error && <p role="alert" className="notice notice-error">{error}</p>}
      <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr_1fr]">
        <section className="panel min-w-0 p-4">
          <h2 className="font-semibold">Decision path</h2>
          <div className="relative my-4">
            <svg className="pointer-events-none absolute right-0 top-0" width="68" height={graph.nodes.length * 84} aria-hidden="true">
              {graph.nodes.flatMap((node, i) => [node.next, node.otherwise].map((target, index) => {
                if (!target) return null;
                const j = graph.nodes.findIndex((n) => n.id === target);
                if (j < 0) return null;
                const a = i * 84 + 25 + index * 15, b = j * 84 + 36;
                const x = 14 + index * 21 + Math.min(26, Math.abs(i - j) * 6);
                return <path key={node.id + index} stroke={index ? "#b78855" : "#469f81"} strokeWidth="2"
                  fill="none" strokeDasharray={index ? "4 3" : undefined}
                  d={`M0 ${a} H${x} V${b} H2 m5 -4 l-5 4 5 4`} />;
              }))}
            </svg>
            <ol aria-label="Workflow steps" className="pr-[68px]">
              {graph.nodes.map((node) => (
                <li key={node.id} className="h-[84px]">
                  <button type="button" aria-pressed={active === node.id} onClick={() => setActive(node.id)}
                    className={`block h-[72px] w-full rounded-xl border p-2 text-left shadow-md transition-transform hover:-translate-y-0.5 motion-reduce:transform-none ${active === node.id ? "border-accent bg-accent/10" : "border-line"}`}>
                    <strong className="block truncate text-sm">{symbols[node.kind]} {labels[node.kind]}</strong>
                    <span className="block truncate font-mono text-[11px] text-muted">{node.id} {node.next && "→ " + node.next} {node.otherwise && "/ " + node.otherwise}</span>
                    <span className="block truncate text-xs">{node.text}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
          <button type="button" className="btn btn-ghost" disabled={graph.nodes.length >= 18} onClick={() => {
            let id = "step1";
            for (let n = 2; graph.nodes.some((node) => node.id === id); n++) id = "step" + n;
            edit([...graph.nodes, { id, kind: "reply", text: "New reply" }]); setActive(id);
          }}>Add step</button>
        </section>
        <section className="panel min-w-0 space-y-4 p-4">
          <h2 className="font-semibold">Edit · {selected.id}</h2>
          <label className="field-label block">Step type
            <select className="input mt-1" disabled={selected.id === "start"} value={selected.kind} onChange={(e) => {
              const kind = e.target.value as Step["kind"];
              update({ kind, ...wiring(kind) });
            }}>{kinds.map((kind) => <option key={kind} value={kind}>{labels[kind]}</option>)}</select>
          </label>
          <label className="field-label block">{selected.kind === "condition" ? "Match any term, separated by commas" : "Step text"}
            <textarea rows={4} className="input mt-1" maxLength={240} value={selected.text} onChange={(e) => update({ text: e.target.value })} />
          </label>
          {selected.next !== undefined && destination("next", selected.kind === "collect" ? "Continue to" : "Success path")}
          {selected.otherwise !== undefined && destination("otherwise", "Fallback path")}
          <p className="text-xs leading-relaxed text-muted">Solid lines follow the main path. Dashed lines show a failed lookup or unmatched phrase. Failed lookups must go to team review.</p>
          {active !== "start" && <button className="btn btn-ghost btn-sm" onClick={() => {
            edit(graph.nodes.filter((n) => n.id !== active).map((n) => ({
              ...n, next: n.next === active ? "" : n.next, otherwise: n.otherwise === active ? "" : n.otherwise,
            }))); setActive("start");
          }}>Remove step</button>}
        </section>
        <section className="panel min-w-0 space-y-4 p-4">
          <h2 className="font-semibold">{fork ? "Branch from run " + fork.run.number + " · turn " + (fork.turn + 1) : "Test conversation"}</h2>
          <label className="field-label block">{fork ? "Replacement response" : "Fictional responses, one per line"}
            <textarea rows={3} className="input mt-1" maxLength={4320} value={answers} onChange={(e) => setAnswers(e.target.value)} />
          </label>
          <label className="field-label block">CRM scenario
            <select className="input mt-1" value={fixture} onChange={(e) => setFixture(e.target.value as Fixture)}>
              <option value="available">Available · 80 ms</option><option value="outage">Outage · 200 ms</option>
              <option value="slow">Slow · 3 s with 1 s timeout</option>
            </select>
          </label>
          <button className="btn btn-primary" onClick={trial}>{fork ? "Run branch" : "Run test"}</button>
          {fork && <button className="btn btn-ghost" onClick={() => setFork(undefined)}>Cancel branch</button>}
          {runs.length > 0 && <label className="field-label block">Recent runs
            <select className="input mt-1" value={shown ?? ""} onChange={(e) => { setShown(Number(e.target.value)); setFork(undefined); }}>
              <option disabled value="">Open a saved trace</option>
              {runs.map((r) => <option key={r.number} value={r.number}>Run {r.number} · {r.trace.result} {r.parent && "(from " + r.parent + ")"}</option>)}
            </select>
          </label>}
          {run && <>
            <p role="status" className="badge badge-accent">{run.trace.result} · {run.trace.elapsed} ms simulated</p>
            <ol className="space-y-2 text-sm">{run.trace.steps.map((s) => <li className="break-words border-l-2 border-line pl-3" key={s.id}>
              <strong>{s.id}</strong> · {s.note}
            </li>)}</ol>
            {run.trace.inputs.map((input, i) => <button key={i} className="btn btn-ghost btn-sm" onClick={() => {
              setFork({ run, turn: i }); setAnswers(input); setFixture(run.trace.fixture);
            }}>Branch at turn {i + 1}</button>)}
          </>}
        </section>
      </div>
    </div>
  );
}
