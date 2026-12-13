export const CALL_STATES = ["ringing", "answered", "completed", "busy", "failed", "no_answer"] as const;

export type CallSummary = {
  id: string;
  employee: string;
  direction: string;
  status: string;
  event: string;
  seconds: number | null;
  hangup: string;
};

// Export the displayed snapshot. No contact details, provider IDs or transcript.
export function callCsv(rows: CallSummary[]) {
  const quote = (value: string | number | null) => {
    const text = String(value ?? "").replace(/[\r\n\t]/g, " ");
    const safe = /^\s*[=+@-]/u.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return [
    "Call ID,Employee,Direction,Status,Last event (UTC),Duration (seconds),Hangup request",
    ...rows.map((row) => [row.id, row.employee, row.direction, row.status, row.event, row.seconds, row.hangup]
      .map(quote).join(",")),
  ].join("\r\n") + "\r\n";
}
