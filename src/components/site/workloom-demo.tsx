"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

type Scenario = {
  id: string;
  label: string;
  thread: number;
  request: string;
  steps: { title: string; detail: string }[];
  receipt: { id: string; status: "verified" | "uncertain"; outcome: string; evidence: string[] };
};

const SCENARIOS: readonly [Scenario, ...Scenario[]] = [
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
    receipt: { id: "DEMO-LD-1042", status: "verified", outcome: "Outcome captured · confirmed by the store", evidence: ["Consent on file", "Window checked", "1 tool call verified"] },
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
    receipt: { id: "DEMO-KB-2210", status: "verified", outcome: "Answered · 2 sources cited", evidence: ["Return policy §3", "Delivery FAQ", "No handoff needed"] },
  },
  {
    id: "booking",
    label: "Appointment",
    thread: 4,
    request: "“Please book the 10:00 slot we talked about.”",
    steps: [
      { title: "Input", detail: "The caller asks for a specific slot during a live or simulated conversation." },
      { title: "Policy gate", detail: "The request waits for confirmation and checks the calendar for an available slot." },
      { title: "Tool verification", detail: "The booking is created once, then re-read from the calendar before the employee says it is booked." },
      { title: "Receipt", detail: "The matching calendar event gives the employee a reference for the confirmed appointment." },
    ],
    receipt: { id: "DEMO-BK-3077", status: "verified", outcome: "Booked · confirmed by the calendar", evidence: ["10:00 IST", "No overlap", "Single booking"] },
  },
  {
    id: "timeout",
    label: "Booking timeout",
    thread: 4,
    request: "“Yes, please book the 10:00 appointment.”",
    steps: [
      { title: "Input", detail: "The customer confirms the specific appointment in the proposal." },
      { title: "Policy gate", detail: "The approval applies to this appointment. The employee submits a single booking request." },
      { title: "Tool verification", detail: "The sample calendar times out before returning an event that matches the request." },
      { title: "Receipt", detail: "The employee reports that the booking is unconfirmed. A teammate can check the calendar before retrying." },
    ],
    receipt: {
      id: "DEMO-BK-3078",
      status: "uncertain",
      outcome: "Outcome uncertain · calendar confirmation is pending",
      evidence: ["Approval recorded", "One request sent", "Matching event unavailable"],
    },
  },
];

const WorkloomSpatial = dynamic(
  () => import("./workloom-spatial").then((module) => module.WorkloomSpatial),
  { ssr: false },
);
const STEP_MS = 1150;

export function WorkloomDemo({ children }: { children: ReactNode }) {
  const [scenarioIndex, setScenarioIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [running, setRunning] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [spatialReady, setSpatialReady] = useState(false);
  const [angle, setAngle] = useState(0.32);
  const frame = useRef<number | null>(null);
  const scenario = SCENARIOS[scenarioIndex] ?? SCENARIOS[0];
  const completed = progress >= 1;
  const activeStep = Math.floor(progress * scenario.steps.length);

  const cancelFrame = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    function syncMotionPreference() {
      setReducedMotion(query.matches);
      if (query.matches) {
        cancelFrame();
        setRunning(false);
      }
    }
    syncMotionPreference();
    query.addEventListener("change", syncMotionPreference);
    return () => {
      query.removeEventListener("change", syncMotionPreference);
      cancelFrame();
    };
  }, [cancelFrame]);

  function pause() {
    cancelFrame();
    setRunning(false);
  }

  function reset() {
    pause();
    setProgress(0);
  }

  function togglePlayback() {
    if (running) {
      pause();
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const from = completed ? 0 : progress;
    let start: number | undefined;
    setProgress(from);
    setRunning(true);
    const tick = (time: number) => {
      start ??= time;
      const next = Math.min(1, from + (time - start) / (STEP_MS * scenario.steps.length));
      setProgress(next);
      if (next >= 1) {
        frame.current = null;
        setRunning(false);
        return;
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }

  function advance() {
    pause();
    setProgress(Math.min(1, (activeStep + 1) / scenario.steps.length));
  }

  const currentStep = scenario.steps[activeStep];

  return (
    <figure className="workloom" id="demo" aria-labelledby="workloom-caption">
      <div className="workloom-stage" data-spatial={spatialReady}>
        <div className="workloom-render">
          <div className="workloom-poster" aria-hidden="true" />
          <WorkloomSpatial
            activeThread={scenario.thread}
            progress={progress}
            outcome={completed ? scenario.receipt.status : null}
            angle={angle}
            onAngle={setAngle}
            onReady={setSpatialReady}
          />
        </div>
        {children}
        <div className="workloom-view">
          <span className="workloom-mode">{spatialReady ? "Interactive 3D" : "Scene preview"}</span>
          {spatialReady && (
            <div role="group" aria-label="Rotate Workloom">
              <button type="button" aria-label="Rotate left" onClick={() => setAngle((view) => Math.max(-0.8, view - 0.25))}>
                <span aria-hidden="true">↶</span>
              </button>
              <button type="button" aria-label="Rotate right" onClick={() => setAngle((view) => Math.min(0.8, view + 0.25))}>
                <span aria-hidden="true">↷</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="workloom-head" id="demo-controls">
        <div className="workloom-choices" role="group" aria-label="Choose a sample job">
          {SCENARIOS.map((item, index) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={index === scenarioIndex}
              onClick={() => {
                setScenarioIndex(index);
                reset();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="workloom-controls" role="group" aria-label="Demo playback">
          <button type="button" className="workloom-control workloom-control-primary" onClick={togglePlayback} disabled={reducedMotion}>
            {running ? "Pause" : completed ? "Replay" : "Play"}
          </button>
          <button type="button" className="workloom-control" onClick={advance} disabled={completed}>Step</button>
          <button type="button" className="workloom-control" onClick={reset} disabled={progress === 0 && !running}>Reset</button>
        </div>
      </div>

      <div className="workloom-details">
        <div className="workloom-readout">
          <p className="workloom-request">{scenario.request}</p>
          <ol className="workloom-steps">
            {scenario.steps.map((step, index) => (
              <li
                key={step.title}
                aria-current={index === activeStep ? "step" : undefined}
                data-state={index < activeStep ? "done" : index === activeStep ? "active" : "todo"}
              >
                <span className="workloom-step-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                <span>
                  <strong>{step.title}</strong>
                  <span>{step.detail}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>

        <p className="sr-only" role="status">
          {completed ? scenario.receipt.outcome : currentStep?.title}
        </p>
        <div className="workloom-receipt" data-outcome={completed ? scenario.receipt.status : "pending"}>
          <div>
            <span className="workloom-receipt-id">
              {completed ? `Receipt ${scenario.receipt.id}` : "Receipt pending"}
            </span>
            <p>{completed ? scenario.receipt.outcome : "Step through the sequence to see the receipt."}</p>
          </div>
          <details key={scenario.id + completed}>
            <summary>{completed ? "Inspect evidence" : "Read the sample outcome"}</summary>
            {!completed && <p>{scenario.receipt.outcome}</p>}
            <ul>
              {scenario.receipt.evidence.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </details>
        </div>

      </div>
      <p id="workloom-caption" className="workloom-note">
        {reducedMotion ? "Sample data · Use Step to advance." : "Sample data · Actions are simulated."}
      </p>
    </figure>
  );
}
