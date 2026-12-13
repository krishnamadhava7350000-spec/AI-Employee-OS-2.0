"use client";

import { callCsv, type CallSummary } from "@/lib/call-report";

export function CallExport({ rows, page }: { rows: CallSummary[]; page: number }) {
  function download() {
    const blob = new Blob(["\uFEFF", callCsv(rows)], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "calls-page-" + page + ".csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return <button type="button" className="btn btn-ghost" onClick={download}>Export page as CSV</button>;
}
