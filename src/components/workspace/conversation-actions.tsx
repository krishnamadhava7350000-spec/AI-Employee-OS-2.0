import { formatConversationTime } from "@/lib/conversation-filters";
import type { ConversationAction } from "@/lib/data/conversations";

const toolLabels: Readonly<Record<string, string>> = {
  request_human_handoff: "Human handoff",
  check_calendar_slot: "Calendar availability",
  book_calendar_slot: "Calendar booking",
};

const states: Readonly<Record<string, { label: string; className: string }>> = {
  proposed: { label: "Awaiting approval", className: "badge badge-warn" },
  confirmed: { label: "Approved", className: "badge" },
  executing: { label: "Running", className: "badge" },
  executed: { label: "Verified", className: "badge badge-accent" },
  failed: { label: "Failed", className: "badge badge-warn" },
  uncertain: { label: "Outcome uncertain", className: "badge badge-warn" },
  cancelled: { label: "Cancelled", className: "badge" },
  expired: { label: "Approval expired", className: "badge" },
};

export function ConversationActions({ actions }: { actions: ConversationAction[] | null }) {
  return (
    <section id="action-evidence" aria-labelledby="action-evidence-title" className="panel mx-auto mb-4 max-w-[820px]">
      <div className="panel-head">
        <h2 id="action-evidence-title" className="text-[13.5px] font-medium">Action evidence</h2>
        {actions?.length === 20 && <span className="text-xs text-muted">Latest 20</span>}
      </div>
      {actions === null ? (
        <p className="p-4 text-sm text-muted">Action evidence is temporarily unavailable.</p>
      ) : actions.length === 0 ? (
        <p className="p-4 text-sm text-muted">No actions were recorded for this conversation.</p>
      ) : (
        <ul className="divide-y divide-line">
          {actions.map((action) => {
            const state = Object.hasOwn(states, action.status) ? states[action.status] : undefined;
            const tool = Object.hasOwn(toolLabels, action.tool_name) ? toolLabels[action.tool_name] : "Employee action";
            return (
              <li key={action.id} className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-medium">{tool}</h3>
                  <span className={state?.className ?? "badge"}>{state?.label ?? "Unknown outcome"}</span>
                </div>
                <details className="mt-2 text-xs text-muted">
                  <summary className="w-fit cursor-pointer py-1 text-ink">Inspect action</summary>
                  <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                    <div>
                      <dt>Recorded</dt>
                      <dd><time dateTime={action.created_at}>{formatConversationTime(action.created_at)} IST</time></dd>
                    </div>
                    <div>
                      <dt>Last change</dt>
                      <dd><time dateTime={action.updated_at}>{formatConversationTime(action.updated_at)} IST</time></dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt>Action reference</dt>
                      <dd className="break-all font-mono">{action.id}</dd>
                    </div>
                  </dl>
                  {action.status === "uncertain" && (
                    <p className="mt-2">Check the connected system for a matching result before retrying this action.</p>
                  )}
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
