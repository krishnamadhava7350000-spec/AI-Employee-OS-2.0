import { WorkspaceObject } from "./module-object";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="station-header">
      <div className="station-heading">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] sm:text-[32px]">
          {title}
        </h1>
        {description && (
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">
            {description}
          </p>
        )}
        {actions && <div className="station-actions">{actions}</div>}
      </div>
      <WorkspaceObject />
    </header>
  );
}
