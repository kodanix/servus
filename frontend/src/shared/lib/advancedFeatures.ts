import { useSyncExternalStore } from "react";
import { readPreference } from "./preferences";

const KEY = "servus.advanced";
const EVENT = "servus-advanced-features";

function read(): boolean {
  return readPreference(KEY) === "1";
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
