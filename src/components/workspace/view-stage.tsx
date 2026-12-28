"use client";

import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

export function ViewStage({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  return (
    <div className="view-stage" key={query ? `${pathname}?${query}` : pathname}>
      {children}
    </div>
  );
}
