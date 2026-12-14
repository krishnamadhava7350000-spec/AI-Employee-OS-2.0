"use client";

import { useState, type ComponentProps } from "react";
import { leadOpening } from "@/lib/brain/call-rehearsal";
import { EmployeeChat } from "./employee-chat";

export function LeadPractice({
  organization,
  ...chat
}: ComponentProps<typeof EmployeeChat> & { organization: string }) {
  const [opening, setOpening] = useState(chat.greeting);
  const [error, setError] = useState("");
  const [run, setRun] = useState(0);
  return (
    <>
      <form
        className="panel mb-4 space-y-3 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          try {
            const next = leadOpening(chat.employeeName, organization, {
              name: String(data.get("name") ?? ""),
              course: String(data.get("course") ?? ""),
            });
            setOpening(next);
            setError("");
            setRun((value) => value + 1);
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        <h2 className="font-medium">Practice a personalized introduction</h2>
        <p className="text-sm text-muted">
          Use a fictional lead. Both fields are optional and stay in this tab. Each test starts a fresh
          rehearsal.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="field-label">
            Lead name
            <input className="input" name="name" autoComplete="off" maxLength={80} />
          </label>
          <label className="field-label">
            Course
            <input className="input" name="course" autoComplete="off" maxLength={100} />
          </label>
        </div>
        <button className="btn btn-primary btn-sm">Test introduction</button>
        {error && (
          <p role="alert" className="notice notice-error">
            {error}
          </p>
        )}
      </form>
      <EmployeeChat key={run} {...chat} greeting={opening} />
    </>
  );
}
