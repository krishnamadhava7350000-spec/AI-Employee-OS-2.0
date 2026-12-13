"use client";

import { useState } from "react";
import { advance, examplePolicy, ist, queue, type Policy, type Queue } from "@/lib/simulation/schedule";

export function ScheduleTrial() {
  const [trial, setTrial] = useState<{ policy: Policy; state: Queue }>();
  const [error, setError] = useState(false);
  return <details className="panel mb-5 p-4">
    <summary className="cursor-pointer font-semibold">Try a calling schedule</summary>
    <p className="my-3 text-sm text-muted">Offline rehearsal with one fictional contact. Weekdays in India Standard Time. The first attempt waits at least 10 seconds. No leads, credits or calls are used.</p>
    <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(e) => {
      e.preventDefault();
      const fields = new FormData(e.currentTarget);
      const policy = { ...examplePolicy, attempts: Number(fields.get("attempts")), openingHour: Number(fields.get("open")),
        closingHour: Number(fields.get("close")), strategy: fields.get("strategy") as Policy["strategy"],
        holidays: fields.get("holiday") ? [String(fields.get("holiday"))] : [] };
      try {
        const state = queue(Date.parse(fields.get("arrival") + "+05:30"), policy);
        setTrial({ state, policy }); setError(false);
      } catch { setTrial(undefined); setError(true); }
    }}>
      <label className="field-label">Arrival in IST<input className="input" name="arrival" type="datetime-local" defaultValue="2027-01-04T09:00" required /></label>
      <label className="field-label">Closed date<input className="input" name="holiday" type="date" /></label>
      <label className="field-label">Attempt limit<input className="input" name="attempts" type="number" min="1" max="10" required defaultValue="3" /></label>
      <label className="field-label">Opening hour<input name="open" className="input" type="number" min="0" max="23" defaultValue="9" required /></label>
      <label className="field-label">Closing hour<input name="close" className="input" type="number" min="1" max="24" defaultValue="18" required /></label>
      <label className="field-label">Retry delay<select name="strategy" className="input"><option value="ladder">20 min, then 120 min</option><option value="hourly">Hourly</option><option value="daily">Daily</option></select></label>
      <button className="btn btn-ghost" type="submit">Start schedule test</button>
    </form>
    {error && <p role="alert">Check dates, attempt limit and opening hours.</p>}
    {trial && <div className="mt-4 space-y-3">
      <ol className="text-sm">{trial.state.events.map((event, i) => <li key={i}>{ist(event.time)} · {event.outcome}</li>)}</ol>
      <p role="status">{trial.state.next === null ? "Test stopped" : "Next eligible time · " + ist(trial.state.next) + " IST"}</p>
      {trial.state.next !== null && <div className="flex flex-wrap gap-2">
        {(["no answer", "answered", "carrier rejected", "unknown", "opt out"] as const).map((result) =>
          <button key={result} className="btn btn-ghost btn-sm" onClick={() => setTrial({ ...trial,
            state: advance(trial.state, trial.policy, trial.state.next!, result !== "opt out", result === "opt out" ? "no answer" : result),
          })}>Simulate {result}</button>)}
      </div>}
    </div>}
  </details>;
}
