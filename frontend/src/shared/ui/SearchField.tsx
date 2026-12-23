import { LoaderCircle, Search, X } from "lucide-react";
import {
  useEffect,
  useRef,
  type KeyboardEventHandler,
  type ReactNode,
  type RefObject,
} from "react";
import { t } from "../i18n";
import "./search-field.css";

export function SearchField({
  value,
  onChange,
  label,
  placeholder,
  busy = false,
  className = "",
  children,
  containerRef,
  onKeyDown,
  autoFocus = false,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  busy?: boolean;
  className?: string;
  children?: ReactNode;
  containerRef?: RefObject<HTMLDivElement | null>;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  /** For a field that appears because someone asked to search. */
  autoFocus?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!autoFocus) return;
    // The menu that opened the field first gives the focus back to its button.
    const timer = window.setTimeout(() => input.current?.focus(), 120);
    return () => clearTimeout(timer);
  }, [autoFocus]);
  return (
    <div
      className={`servus-search-field ${className}`}
      ref={containerRef}
      role="search"
      aria-label={label}
      aria-busy={busy}
    >
      {busy ? (
        <LoaderCircle
          size={16}
          className="spin servus-search-field-icon"
          aria-label={t("Searching…")}
        />
      ) : (
        <Search
          size={16}
          className="servus-search-field-icon"
          aria-hidden="true"
        />
      )}
      <input
        ref={input}
        value={value}
        aria-label={label}
        placeholder={placeholder || label}
        maxLength={200}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value) {
            event.preventDefault();
            event.stopPropagation();
            onChange("");
          } else onKeyDown?.(event);
        }}
      />
      {children}
      {value && (
        <button
          type="button"
          className="icon-button servus-search-field-clear"
          aria-label={t("Clear search")}
          title={t("Clear search")}
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}
