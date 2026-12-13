"use client";

import { useState } from "react";
import { recipientPage } from "@/app/(workspace)/campaigns/actions";
import { PAGE_SIZE } from "@/lib/data/pages";

type Contact = { id: string; name: string; phone: string };

export function RecipientPicker({ workspace, limit, initial, total }: {
  workspace: string; limit: number; initial: Contact[]; total: number;
}) {
  const [chosen, setChosen] = useState<Contact[]>([]);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState({ rows: initial, total, page: 1, search: "" });
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  async function load(page: number, search: string) {
    if (loading) return;
    setLoading(true);
    setFailed(false);
    try {
      const data = await recipientPage(workspace, page, search);
      if (data) setResult({ ...data, page, search });
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }
  const remove = (id: string) => setChosen((old) => old.filter((lead) => lead.id !== id));
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="field-label">Recipients</legend>
      <div className="flex gap-2">
        <input aria-label="Find eligible contacts" className="input min-w-0" maxLength={80}
          value={query} placeholder="Search eligible contacts by name" onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void load(1, query.trim()); } }} />
        <button type="button" disabled={loading} className="btn btn-ghost" onClick={() => load(1, query.trim())}>Search</button>
      </div>
      <p aria-live="polite" className="text-sm text-muted">{chosen.length} of {limit} selected · {result.total} eligible matches</p>
      {failed && <p role="alert">Could not load contacts. Your selections are preserved.</p>}
      {chosen.map((lead) => <span key={lead.id}>
        <input type="hidden" name="leads" value={lead.id} />
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => remove(lead.id)}
          aria-label={"Remove " + lead.name + " " + lead.phone}>{lead.name} ×</button>
      </span>)}
      <ul className="max-h-64 divide-y divide-line overflow-y-auto rounded-lg border border-line" key={result.page + result.search}>
        {result.rows.map((lead) => {
          const has = chosen.some((item) => lead.id === item.id);
          return <li key={lead.id}><label className="flex cursor-pointer items-center gap-3 p-3">
            <input type="checkbox" checked={has} disabled={!has && chosen.length >= limit}
              onChange={() => has ? remove(lead.id) : setChosen((old) => [...old, lead])} />
            <span className="min-w-0 break-words text-sm">{lead.name} <small>{lead.phone}</small></span>
          </label></li>;
        })}
      </ul>
      <div className="flex items-center gap-3 text-sm">
        <button type="button" className="btn btn-ghost btn-sm" disabled={loading || result.page <= 1} onClick={() => load(result.page - 1, result.search)}>Previous</button>
        <span>{loading ? "Loading…" : "Page " + result.page}</span>
        <button type="button" className="btn btn-ghost btn-sm" disabled={loading || result.page * PAGE_SIZE >= result.total} onClick={() => load(result.page + 1, result.search)}>Next</button>
      </div>
    </fieldset>
  );
}
