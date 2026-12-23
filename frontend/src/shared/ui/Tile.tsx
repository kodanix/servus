import type { ReactNode } from "react";

/** One big, plainly named thing a person can do. */
export function Tile({
  icon,
  tone,
  title,
  text,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  tone?: string;
  title: string;
  text?: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="tile"
      data-tone={tone}
      onClick={onClick}
      disabled={disabled}
    >
      <span className="tile-icon" aria-hidden="true">
        {icon}
      </span>
      <strong>{title}</strong>
      {text && <span>{text}</span>}
    </button>
  );
}
