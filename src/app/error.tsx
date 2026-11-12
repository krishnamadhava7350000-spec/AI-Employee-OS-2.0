"use client";

import Link from "next/link";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="onboarding-shell grid-surface">
      <div className="panel w-full max-w-[460px] p-7 text-center">
        <p className="eyebrow">Unexpected error</p>
        <h1 className="mt-3 text-[23px] font-medium tracking-[-0.025em]">
          That request could not be completed.
        </h1>
        <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
          The failure was contained and no tenant data was exposed. Try the
          action again, or return to the workspace.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={reset}
            className="btn btn-primary btn-sm"
          >
            Try again
          </button>
          <Link href="/dashboard" className="btn btn-ghost btn-sm">
            Back to workspace
          </Link>
        </div>
      </div>
    </div>
  );
}
