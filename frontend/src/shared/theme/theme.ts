import { useSyncExternalStore } from "react";
import { readPreference } from "../lib/preferences";

export type Theme = "dark" | "light" | "system";
const key = "servus.theme";
const system = window.matchMedia("(prefers-color-scheme: light)");
const listeners = new Set<() => void>();
const valid = (value: string): Theme =>
  value === "light" || value === "system" ? value : "dark";
let selected = valid(readPreference(key, "dark"));

function apply() {
  const resolved =
    selected === "system" ? (system.matches ? "light" : "dark") : selected;
  document.documentElement.dataset.theme = resolved;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute(
      "content",
      getComputedStyle(document.documentElement)
        .getPropertyValue("--frame")
        .trim(),
    );
  void window.servusDesktop?.setFrame?.(resolved).catch(() => {});
  listeners.forEach((listener) => listener());
}
export function initializeTheme() {
  apply();
  system.addEventListener("change", apply);
  window.addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) {
      selected = valid(readPreference(key, "dark"));
      apply();
    }
  });
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, () => selected);
  function setTheme(value: Theme) {
    selected = value;
    apply();
    try {
      localStorage.setItem(key, value);
    } catch {
      /* The chosen theme still works for this session. */
    }
  }
  return { theme, setTheme };
}
