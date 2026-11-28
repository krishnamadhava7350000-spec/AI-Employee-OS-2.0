"use client";

import { useState } from "react";

const EXAMPLES = [
  {
    label: "Answer a question",
    request: "Can I return a shirt after a week?",
    reply: "Yes. Our return policy gives you 14 days from delivery. Keep your order number handy.",
    evidence: "Source · Store return policy",
    heading: "Start with what your team knows.",
    detail: "Give each employee approved policies, product details, and answers to common questions.",
  },
  {
    label: "Hand off a request",
    request: "Can someone tell me when this item will be back in stock?",
    reply: "I don’t have a restock date. Would you like me to send that question to the team?",
    evidence: "Handoff waits for confirmation",
    heading: "Give your team a clear handoff.",
    detail: "When details are missing, the employee can ask for approval to create a follow-up for your team.",
  },
  {
    label: "Verify an action",
    request: "Please book the 10:00 appointment we discussed.",
    reply: "The calendar confirmed your 10:00 appointment.",
    evidence: "Confirmed by the connected calendar",
    heading: "Verify the outcome before replying.",
    detail: "With a calendar connected, the employee asks for confirmation and checks the booking outcome before reporting it.",
  },
] as const;

export function WorkflowExample() {
  const [selected, setSelected] = useState(0);
  const current = EXAMPLES[selected] ?? EXAMPLES[0];

  return (
    <div className="workflow-demo">
      <div className="workflow-choices" role="group" aria-label="Explore example workflows">
        {EXAMPLES.map((example, index) => (
          <button key={example.label} type="button" aria-pressed={index === selected} aria-controls="workflow-example"
            onClick={() => setSelected(index)}>
            {example.label}
          </button>
        ))}
      </div>
      <div className="workflow-result" id="workflow-example" aria-live="polite">
        <div className="workflow-explanation">
          <h3>{current.heading}</h3>
          <p>{current.detail}</p>
        </div>
        <dl className="workflow-conversation">
          <div><dt>Customer</dt><dd>{current.request}</dd></div>
          <div><dt>AI employee</dt><dd>{current.reply}</dd></div>
          <div><dt className="sr-only">Outcome</dt><dd className="workflow-evidence">{current.evidence}</dd></div>
        </dl>
      </div>
    </div>
  );
}
