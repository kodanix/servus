import type { ReactNode } from "react";

/** One setting: what it is on the left, its control on the right. */
export function SettingRow({
  title,
  text,
  children,
}: {
  title: string;
  text?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="setting-row">
      <div>
        <strong>{title}</strong>
        {text && <p>{text}</p>}
      </div>
      {children}
    </div>
  );
}

/** A setting that is on or off. The whole row can be pressed. */
export function SwitchRow({
  title,
  text,
  checked,
  onChange,
  disabled,
}: {
  title: string;
  text?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="setting-row">
      <span>
        <strong>{title}</strong>
        {text && <small>{text}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        aria-label={title}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}
