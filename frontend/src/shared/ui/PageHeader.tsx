import type { ReactNode } from "react";

/** The one heading every page starts with: what this page is, and its main action. */
export function PageHeader({
  title,
  description,
  badge,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  badge?: ReactNode;
  /** Buttons at the end of the heading. */
  children?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        <h1>
          {title}
          {badge && <span className="beta-badge">{badge}</span>}
        </h1>
        {description && <p className="muted">{description}</p>}
      </div>
      {children}
    </header>
  );
}
