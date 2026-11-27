import Link from "next/link";

export function LogoMark({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <rect x="2" y="2" width="9" height="9" rx="2.6" fill="var(--color-ink)" />
      <rect
        x="13"
        y="2"
        width="9"
        height="9"
        rx="2.6"
        fill="var(--color-ink)"
        opacity="0.28"
      />
      <rect
        x="2"
        y="13"
        width="9"
        height="9"
        rx="2.6"
        fill="var(--color-ink)"
        opacity="0.28"
      />
      <rect x="13" y="13" width="9" height="9" rx="2.6" fill="var(--color-accent)" />
    </svg>
  );
}

export function Logo({
  href = "/",
  compact = false,
}: {
  href?: string;
  compact?: boolean;
}) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-2.5"
      aria-label="AI Employee OS home"
    >
      <LogoMark />
      {!compact && (
        <span className="text-[14.5px] font-semibold tracking-[-0.01em]">
          AI Employee <span className="text-muted">OS</span>
        </span>
      )}
    </Link>
  );
}
