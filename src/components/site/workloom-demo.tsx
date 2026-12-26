"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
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

const STAGES = [
  {
    id: "intake",
    name: "Intake",
    angle: 1.66,
    detail: "A customer request enters through a configured channel and is scoped to one workspace.",
    icon: <><path d="M12 4v10m0 0 4-4m-4 4-4-4" /><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></>,
  },
  {
    id: "policy",
    name: "Policy gate",
    angle: 0.38,
    detail: "The employee checks permissions and the approval required for the requested action.",
    icon: <><path d="M12 3 5 6v5c0 4.4 2.9 7.9 7 10 4.1-2.1 7-5.6 7-10V6l-7-3Z" /><path d="m9 12 2 2 4-4" /></>,
  },
  {
    id: "tool",
    name: "Tool verification",
    angle: -0.22,
    detail: "The employee performs the action, then reads the result back. An unconfirmed result stays unconfirmed.",
    icon: <><path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6Z" /><path d="m8.5 12 2.3 2.3 4.7-4.7" /></>,
  },
  {
    id: "receipt",
    name: "Receipt",
    angle: -0.68,
    detail: "The outcome is recorded with the checks that passed, the sources used and who approved it.",
    icon: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" /><path d="M9 8h6M9 12h6" /></>,
  },
] as const;

const WorkloomSpatial = dynamic(
  () => import("./workloom-spatial").then((module) => module.WorkloomSpatial),
  { ssr: false },
);
const STEP_MS = 1150;

export function WorkloomDemo({ children }: { children: ReactNode }) {
  const [scenarioIndex, setScenarioIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [running, setRunning] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(true);
  const [mode, setMode] = useState<"loading" | "live" | "film" | "poster">("loading");
  const [motionPaused, setMotionPaused] = useState(false);
  const [exploded, setExploded] = useState(false);
  const [angle, setAngle] = useState(0);
  const film = useRef<HTMLVideoElement>(null);
  const poster = useRef<HTMLImageElement>(null);
  const posterReady = useRef(false);
  const [loadScene, setLoadScene] = useState(false);
  const [wide, setWide] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 721px)");
    function sync() {
      setWide(query.matches);
      if (!query.matches) {
        // Small screens use the light hero without the WebGL instrument.
        setLoadScene(false);
        setMode("poster");
      } else if (posterReady.current) {
        setLoadScene(true);
      }
    }
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const image = poster.current;
    if (!image) return;
    let mounted = true;
    let frame = 0;
    function afterPoster() {
      if (!mounted) return;
      posterReady.current = true;
      if (!window.matchMedia("(min-width: 721px)").matches) return;
      // Give the static hero a paint before allocating the WebGL scene.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => setLoadScene(true));
      });
    }
    image.decode().then(afterPoster, afterPoster);
    return () => {
      mounted = false;
      cancelAnimationFrame(frame);
    };
  }, []);
  const moving = !motionPaused && !reducedMotion;
  const sceneReady = useCallback((ready: boolean) => setMode(ready ? "live" : "film"), []);

  useEffect(() => {
    const video = film.current;
    if (!video) return;
    let visible = false;
    let mounted = true;
    function sync() {
      if (moving && visible && !document.hidden) {
        void video?.play().catch((error: DOMException) => {
          if (mounted && error.name === "NotAllowedError") setMotionPaused(true);
        });
      } else video?.pause();
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false;
      sync();
    });
    observer.observe(video);
    document.addEventListener("visibilitychange", sync);
    return () => {
      mounted = false;
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      video.pause();
    };
  }, [mode, moving, reducedMotion]);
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
    <>
      <section className="site-shell site-hero" aria-labelledby="site-title">
        <figure className="workloom" id="demo" aria-labelledby="workloom-caption">
          <div className="workloom-stage" data-spatial={mode === "live"}>
            <div id="workloom-inspection" className="workloom-render" role="group" aria-label="Workloom instrument" tabIndex={-1}>
              <Image ref={poster} className="workloom-poster" src="/art/workloom-preview.webp" alt=""
                width={800} height={500} priority unoptimized />
              {mode === "film" && !reducedMotion && (
                <video ref={film} className="workloom-film" src="/art/workloom-orbit.mp4"
                  poster="/art/workloom-preview.webp" muted loop playsInline aria-hidden="true"
                  onError={() => setMode("poster")} />
              )}
              {loadScene && wide && <WorkloomSpatial
                activeThread={scenario.thread} progress={progress}
                outcome={completed ? scenario.receipt.status : null}
                angle={angle} exploded={exploded} moving={moving}
                onAngle={setAngle} onReady={sceneReady}
              />}
            </div>
            {children}
            <div className="workloom-view">
              <span className="workloom-mode">{mode === "live" ? "Interactive 3D" : "Scene preview"}</span>
              {mode === "live" && (
                <div role="group" aria-label="View instrument">
                  <button type="button" aria-label="Rotate left" onClick={() => setAngle((v) => v - 0.36)}>↶</button>
                  <button type="button" aria-label="Rotate right" onClick={() => setAngle((v) => v + 0.36)}>↷</button>
                  <button type="button" aria-pressed={exploded} onClick={() => setExploded(!exploded)}>Exploded view</button>
                </div>
              )}
              {(mode === "film" || mode === "live") && !reducedMotion && (
                <button type="button" aria-label={motionPaused ? "Resume motion" : "Pause motion"} onClick={() => {
                  if (motionPaused && film.current) void film.current.play().catch(() => {});
                  setMotionPaused(!motionPaused);
                }}>
                  <span className="workloom-motion-text">{motionPaused ? "Resume motion" : "Pause motion"}</span>
                  <span className="workloom-motion-icon" aria-hidden="true">{motionPaused ? "▶" : "Ⅱ"}</span>
                </button>
              )}
            </div>
          </div>

          <div className="workloom-head" id="demo-controls" tabIndex={-1}>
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
      </section>
      <section id="how" className="site-section" aria-labelledby="how-title">
        <div className="site-shell">
          <div className="site-section-header">
            <h2 id="how-title">Every job takes the same four steps.</h2>
            <p>Each stage has a place in the governed flow and in the sample job.</p>
          </div>
          <ol className="site-stages">
            {STAGES.map((stage, index) => {
              const content = (
                <>
                  <span className="stage-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
                      strokeLinecap="round" strokeLinejoin="round">{stage.icon}</svg>
                  </span>
                  <h3>{stage.name}{wide && <span aria-hidden="true">↗</span>}</h3>
                  <p>{stage.detail}</p>
                </>
              );
              return (
                <li key={stage.id}>
                  {wide ? (
                    <button type="button" onClick={() => {
                      pause();
                      setAngle(stage.angle);
                      setExploded(true);
                      setProgress(index === 3 ? 1 : index / scenario.steps.length);
                      const target = document.getElementById(mode === "live" ? "workloom-inspection" : "demo-controls");
                      target?.focus({ preventScroll: true });
                      target?.scrollIntoView({ block: "center" });
                    }}>
                      {content}
                    </button>
                  ) : (
                    <div className="stage-static">{content}</div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </section>
    </>
  );
}
