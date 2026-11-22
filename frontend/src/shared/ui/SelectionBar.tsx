import { t } from "../i18n";
import { CheckSquare, X } from "lucide-react";
import type { ReactNode } from "react";
import "./selection.css";

export function SelectionBar({
  count,
  total,
  busy,
  selectAll,
  clear,
  finish,
  children,
}: {
  count: number;
  total: number;
  busy: boolean;
  selectAll: () => void;
  clear: () => void;
  finish: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="selection-bar"
      role="region"
      aria-label={t("Bulk actions")}
      aria-busy={busy}
    >
      <div className="selection-summary">
        <CheckSquare size={17} />
        <strong role="status">
          {count}
          {t(" selected")}
        </strong>
        <button
          className="text-button"
          disabled={busy || !total}
          onClick={selectAll}
        >
          {total > 500 ? t("Select first 500") : t("Select all shown")}
        </button>
        <button
          className="text-button"
          disabled={busy || !count}
          onClick={clear}
        >
          {t("Clear")}
        </button>
        <button
          className="icon-button"
          aria-label={t("Leave selection mode")}
          title={t("Done selecting (Esc)")}
          disabled={busy}
          onClick={finish}
        >
          <X size={17} />
        </button>
      </div>
      <div className="selection-actions">{children}</div>
      <small className="selection-hint">
        {t("Shift-click to select a range. Esc to finish.")}
      </small>
    </div>
  );
}

export function SelectionCheck({
  checked,
  label,
  disabled,
  onToggle,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onToggle: (range: boolean) => void;
}) {
  return (
    <label className="selection-check" onClick={(e) => e.stopPropagation()}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onToggle((e.nativeEvent as MouseEvent).shiftKey)}
      />
      <span aria-hidden="true" />
    </label>
  );
}
