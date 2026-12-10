import { useSyncExternalStore } from "react";
import { readPreference } from "./preferences";

/** Pages that only appear in the menu once advanced features are shown. */
export const ADVANCED_PAGES = ["train", "automation", "extensions"] as const;

const KEY = "servus.advanced";
const EVENT = "servus-advanced-features";

function read(): boolean {
  const saved = readPreference(KEY);
  if (saved) return saved === "1";
  // Keep the full menu for people who were already using an advanced page.
  return (ADVANCED_PAGES as readonly string[]).includes(
    readPreference("servus.page"),
  );
}

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function setAdvancedFeatures(enabled: boolean) {
  localStorage.setItem(KEY, enabled ? "1" : "0");
  window.dispatchEvent(new Event(EVENT));
}

export function useAdvancedFeatures(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
