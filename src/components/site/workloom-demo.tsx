"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { WorkloomScene } from "./workloom-scene";

type Scenario = {
  id: string;
  label: string;
  thread: number;
  request: string;
  steps: { title: string; detail: string }[];
  receipt: { id: string; outcome: string; evidence: string[] };
};

const SCENARIOS: Scenario[] = [
  {
    id: "lead",
    label: "New lead",
    thread: 0,
    request: "Website form: “Interested in the 12-month plan — call after 6pm.”",
    steps: [
      { title: "Input", detail: "Name, number and interest arrive from the intake endpoint and are stored against this workspace only." },
      { title: "Policy gate", detail: "Consent is recorded, the number is deduplicated, and the calling window is checked before anything is dialled." },
      { title: "Tool verification", detail: "The outcome is written to the record and read back. An action that does not confirm is reported as unconfirmed." },
      { title: "Receipt", detail: "A receipt is stamped with the checks that passed, who approved them, and what was actually written." },
    ],
    receipt: { id: "LD-1042", outcome: "Outcome captured · confirmed by the store", evidence: ["Consent on file", "Window checked", "1 tool call verified"] },
  },
  {
    id: "knowledge",
    label: "Knowledge question",
    thread: 2,
    request: "“How long do I have to return an order?”",
    steps: [
      { title: "Input", detail: "The question arrives on web chat or in a call transcript." },
      { title: "Policy gate", detail: "Only approved knowledge for this employee is searched. Rejected material is never retrieved." },
      { title: "Tool verification", detail: "The answer cites the documents it used, so a teammate can open the same source." },
      { title: "Receipt", detail: "The receipt lists the sources and the passage ids behind the answer." },
    ],
    receipt: { id: "KB-2210", outcome: "Answered · 2 sources cited", evidence: ["Return policy §3", "Delivery FAQ", "No handoff needed"] },
  },
  {
    id: "booking",
    label: "Appointment",
    thread: 4,
    request: "“Please book the 10:00 slot we talked about.”",
    steps: [
      { title: "Input", detail: "The caller asks for a specific slot during a live or simulated conversation." },
      { title: "Policy gate", detail: "The request waits for confirmation, then checks the calendar for a free, in-hours slot." },
      { title: "Tool verification", detail: "The booking is created once, then re-read from the calendar before the employee says it is booked." },
      { title: "Receipt", detail: "The receipt carries the calendar reference, the time zone, and the confirmation state." },
    ],
    receipt: { id: "BK-3077", outcome: "Booked · confirmed by the calendar", evidence: ["10:00 IST", "No overlap", "Single booking"] },
  },
];

const STEP_MS = 1150;

export function WorkloomDemo() {
  const [scenarioIndex, setScenarioIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [running, setRunning] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const frame = useRef<number | null>(null);
  const last = useRef(0);

  const scenario: Scenario = SCENARIOS[scenarioIndex] ?? SCENARIOS[0]!;

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(query.matches);
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    last.current = 0;
  }, []);

  useEffect(() => {
    if (!running) return;
    const tick = (time: number) => {
      if (!last.current) last.current = time;
      const delta = time - last.current;
      last.current = time;
      setProgress((value) => {
        const next = value + delta / (STEP_MS * scenario.steps.length);
        if (next >= 1) {
          setRunning(false);
          return 1;
        }
        return next;
      });
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return stop;
  }, [running, scenario.steps.length, stop]);

  const replay = () => {
    stop();
    setProgress(0);
    if (reducedMotion) return;
    setRunning(true);
  };

  const advance = () => {
    stop();
    const stepSize = 1 / scenario.steps.length;
    setProgress((value) => Math.min(1, Math.floor(value / stepSize + 0.0001) * stepSize + stepSize));
  };

  const completed = progress >= 1;
  const activeStep = completed ? scenario.steps.length : Math.min(scenario.steps.length - 1, Math.floor(progress * scenario.steps.length));

  return (
    <figure className="workloom" id="demo" aria-labelledby="workloom-caption">
      <div className="workloom-head">
        <div className="workloom-choices" role="group" aria-label="Choose a job to watch">
          {SCENARIOS.map((item, index) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={index === scenarioIndex}
              onClick={() => {
                setScenarioIndex(index);
                stop();
                setProgress(0);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="workloom-data">Demo data</span>
      </div>

      <div className="workloom-stage">
        <WorkloomScene className="workloom-canvas" activeThread={scenario.thread} progress={progress} resolved={completed} />
        <span className="workloom-node workloom-node-input">Input</span>
        <span className="workloom-node workloom-node-gate">Policy</span>
        <span className="workloom-node workloom-node-receipt">Receipt</span>
      </div>

      <div className="workloom-readout" aria-live="polite">
        <p className="workloom-request">{scenario.request}</p>
        <ol className="workloom-steps">
          {scenario.steps.map((step, index) => (
            <li key={step.title} data-state={index < activeStep || completed ? "done" : index === activeStep ? "active" : "todo"}>
              <span className="workloom-step-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              <span>
                <strong>{step.title}</strong>
                <span>{step.detail}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className="workloom-receipt" data-visible={completed}>
        {completed ? (
          <>
            <div>
              <span className="workloom-receipt-id">Receipt {scenario.receipt.id}</span>
              <p>{scenario.receipt.outcome}</p>
            </div>
            <ul>
              {scenario.receipt.evidence.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </>
        ) : (
          <p className="workloom-receipt-pending">
            Receipt pending — the evidence is stamped when the sequence completes.
          </p>
        )}
      </div>

      <div className="workloom-controls">
        <button type="button" className="workloom-control workloom-control-primary" onClick={replay}>
          {progress > 0 && progress < 1 ? "Restart" : "Replay"}
        </button>
        <button
          type="button"
          className="workloom-control"
          onClick={() => {
            if (running) {
              stop();
              setRunning(false);
              return;
            }
            if (progress >= 1) setProgress(0);
            setRunning(true);
          }}
          aria-pressed={running}
          disabled={completed}
        >
          {running ? "Pause" : "Play"}
        </button>
        <button type="button" className="workloom-control" onClick={advance} disabled={completed}>
          Step
        </button>
        <p id="workloom-caption" className="workloom-note">
          {reducedMotion
            ? "Reduced motion is on: the sequence waits for you — use Step."
            : "Synthetic example. No call is placed and no record is changed."}
        </p>
      </div>
    </figure>
  );
}
