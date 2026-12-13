"use client";

import { useState } from "react";
import { exportEmployeeSpec } from "@/lib/validation/employee-spec";

export function EmployeeExport() {
  const [message, setMessage] = useState("");
  return <div className="min-w-0">
    <button type="button" className="btn btn-ghost btn-sm" onClick={(event) => {
      try {
        const spec = exportEmployeeSpec(new FormData(event.currentTarget.form!));
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([spec], { type: "application/json" }));
        link.download = "employee-v1.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        setMessage("Download requested. Review the text and document references before sharing.");
      } catch (error) { setMessage((error as Error).message); }
    }}>Export settings</button>
    <p role="status" className="text-xs text-muted">{message}</p>
  </div>;
}
