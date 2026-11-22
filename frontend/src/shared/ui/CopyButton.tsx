import { t } from "../i18n";
import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import "./copy-button.css";

export function CopyButton({
  value,
  label = t("Copy"),
}: {
  value: string | (() => string);
  label?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(
        typeof value === "function" ? value() : value,
      );
      setState("copied");
      timer.current = setTimeout(() => setState("idle"), 1600);
    } catch {
      setState("failed");
    }
  }
  return (
    <span className="copy-control">
      <button
        type="button"
        className="copy-button"
        onClick={() => void copy()}
        aria-label={label}
      >
        {state === "copied" ? (
          <Check size={14} aria-hidden="true" />
        ) : (
          <Copy size={14} aria-hidden="true" />
        )}
        <span>{state === "copied" ? t("Copied") : label}</span>
      </button>
      <span
        className={state === "failed" ? "copy-error" : "sr-only"}
        role="status"
      >
        {state === "failed"
          ? t("Could not copy. Select the text and copy it manually.")
          : state === "copied"
            ? t("Copied to clipboard")
            : ""}
      </span>
    </span>
  );
}
