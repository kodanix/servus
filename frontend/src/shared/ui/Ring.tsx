import { number } from "../i18n";
import "./ring.css";

export function ringTone(value: number | null) {
  if (value === null) return "off";
  return value >= 90 ? "full" : value >= 75 ? "busy" : "fine";
}

/** A round meter from 0 to 100. Give it a label unless the text around it already says the same. */
export function Ring({
  value,
  label,
}: {
  value: number | null;
  label?: string;
}) {
  const meter = label && value !== null;
  return (
    <svg
      className="ring"
      data-tone={ringTone(value)}
      viewBox="0 0 48 48"
      role={meter ? "meter" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      aria-valuemin={meter ? 0 : undefined}
      aria-valuemax={meter ? 100 : undefined}
      aria-valuenow={meter ? Math.round(value) : undefined}
    >
      <circle cx="24" cy="24" r="20" />
      <circle
        className="ring-value"
        cx="24"
        cy="24"
        r="20"
        pathLength="100"
        strokeDasharray="100"
        strokeDashoffset={100 - (value ?? 0)}
      />
      <text x="24" y="24" textAnchor="middle" dominantBaseline="central">
        {value === null ? "–" : number(value / 100, { style: "percent" })}
      </text>
    </svg>
  );
}
