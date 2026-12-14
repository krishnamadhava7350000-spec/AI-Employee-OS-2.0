"use client";

import { useState } from "react";
import { saveIntakeKey } from "./actions";

export function IntakeCredentials({
  org,
  employees,
}: {
  org: string;
  employees: { id: string; name: string }[];
}) {
  const [id, setId] = useState(employees[0]?.id ?? "");
  const [key, setKey] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function update(revoke: boolean) {
    if (
      !window.confirm(
        revoke
          ? "Disable this employee’s key immediately?"
          : "Replace any existing key? Clients using the old key will lose access.",
      )
    )
      return;
    setBusy(true);
    setKey("");
    setNotice("");
    try {
      const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replaceAll("=", "");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
      const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
      if (!(await saveIntakeKey(org, id, revoke ? null : hex))) throw Error();
      if (!revoke) setKey(token);
      setNotice(
        revoke
          ? "Key disabled."
          : "Copy this key into your server’s secret store now. It will only be shown once.",
      );
    } catch {
      setNotice("Could not verify the change. Check your workspace and try again over HTTPS.");
    } finally {
      setBusy(false);
    }
  }
  if (!employees.length)
    return <p className="text-muted">Create a draft or activate an employee to connect a source.</p>;
  return (
    <div className="min-w-0 space-y-3">
      <label className="field-label">
        Employee
        <select
          className="input"
          disabled={busy}
          value={id}
          onChange={(e) => {
            setKey("");
            setNotice("");
            setId(e.target.value);
          }}
        >
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
      </label>
      <code className="block break-all text-xs">/api/intake/{id}</code>
      <div className="flex flex-wrap gap-2">
        <button disabled={busy} className="btn btn-primary btn-sm" onClick={() => update(false)}>
          Generate new key
        </button>
        <button disabled={busy} className="btn btn-ghost btn-sm" onClick={() => update(true)}>
          Disable key
        </button>
      </div>
      <p className="text-sm" role="status">
        {notice}
      </p>
      {key && (
        <div className="space-y-2">
          <input
            readOnly
            className="input font-mono"
            aria-label="One-time intake key"
            value={key}
            onFocus={(e) => e.target.select()}
          />
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setKey("");
              setNotice("");
            }}
          >
            Hide permanently
          </button>
        </div>
      )}
    </div>
  );
}
