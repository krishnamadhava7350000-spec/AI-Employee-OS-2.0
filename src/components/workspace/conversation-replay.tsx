"use client";

import { ModuleIcon } from "./module-object";
import { useState } from "react";
import { formatConversationTime } from "@/lib/conversation-filters";
import type { ReplayEvent } from "@/lib/conversation-replay";

export function ConversationReplay({ events, page }: { events: ReplayEvent[]; page: number }) {
  const [selected, setSelected] = useState(0);
  const current = events[selected];
  if (!current) return null;

  return (
    <section aria-labelledby="conversation-replay-title" className="panel mx-auto mb-4 max-w-[820px] overflow-hidden">
      <div className="panel-head flex-wrap gap-2">
        <h2 id="conversation-replay-title" className="text-sm font-medium">Conversation replay</h2>
        <p className="text-xs text-muted">Transcript page {page} · Recent actions</p>
      </div>
      <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        <ol aria-label="Recorded events" className="max-h-48 overflow-y-auto border-b border-line px-2 py-2 md:max-h-72 md:border-b-0 md:border-r">
          {events.map((event, index) => (
            <li key={event.id}>
              <button
                type="button"
                className="nav-link w-full text-left"
                data-active={index === selected}
                aria-current={index === selected ? "step" : undefined}
                aria-controls="replay-event"
                onClick={() => setSelected(index)}
              >
                <time className="shrink-0 text-[10px] text-muted" dateTime={event.at}>
                  {formatConversationTime(event.at)}
                </time>
                <span className="min-w-0 truncate text-xs">{event.title}</span>
                {event.kind === "action" && <span className="badge ml-auto">Action</span>}
              </button>
            </li>
          ))}
        </ol>

        <div className="min-w-0 p-4 sm:p-5">
          <div className="min-h-28" id="replay-event" aria-live="polite" aria-atomic="true">
            <article key={current.id} className="replay-sheet">
              <div className="flex flex-wrap items-center gap-2">
                <ModuleIcon href={current.kind === "message" ? "/conversations" : "/follow-ups"} />
                <p className="text-xs text-muted">
                  <time dateTime={current.at}>{formatConversationTime(current.at)} IST</time>
                  <span aria-hidden="true"> · </span>{current.kind === "message" ? "Message" : "Recorded action"}
                </p>
              </div>
              <h3 className="mt-2 text-base font-semibold">{current.title}</h3>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted">{current.detail}</p>
            </article>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-ghost btn-sm" disabled={selected <= 0} onClick={() => setSelected(selected - 1)}>Previous</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={selected >= events.length - 1} onClick={() => setSelected(selected + 1)}>Next</button>
            <a className="btn btn-ghost btn-sm ml-auto" href={`#${current.anchor}`}>
              {current.kind === "message" ? "View in transcript" : "View action evidence"}
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
