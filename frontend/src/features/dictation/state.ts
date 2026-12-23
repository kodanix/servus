import { t, getLocale } from "../../shared/i18n";
import { useSyncExternalStore } from "react";
import { api } from "../../shared/api/client";
import { createResource } from "../../shared/api/resource";
import { readPreference } from "../../shared/lib/preferences";

export type SpeechModel = {
  id: "base" | "small" | "large";
  title: string;
  size_bytes: number;
  ready: boolean;
  chosen: boolean;
};
export type DictationStatus = {
  commands?: Record<string, { paragraph: string; delete_sentence: string }>;
  preferences: {
    model?: SpeechModel["id"];
    warm_seconds: number;
    hotwords: string;
    use_draft_context: boolean;
    corrections_enabled: boolean;
    corrections: { heard: string; replacement: string }[];
    voice_commands: boolean;
  };
  worker: { warm: boolean; busy: boolean; warm_seconds: number };
  ready: boolean;
  runtime_available: boolean;
  model_name: string;
  download_bytes: number;
  max_seconds: number;
  models?: SpeechModel[];
  license: string;
  path: string;
  setup_job: {
    id: string;
    status: string;
    progress: number;
    message: string;
    payload?: { model?: string } | null;
  } | null;
};
export type Transcript = {
  text: string;
  language: string | null;
  language_probability: number | null;
  seconds: number;
  final?: boolean;
  committed_text?: string;
  partial_text?: string;
};
export const dictationResource = createResource<DictationStatus | null>(
  (signal) =>
    api<DictationStatus>("/dictation/status", undefined, "GET", signal),
  null,
  2000,
);
export function useDictationStatus() {
  return useSyncExternalStore(
    dictationResource.subscribe,
    dictationResource.getSnapshot,
  );
}

const key = "servus.dictation.pinned";
const deviceKey = "servus.dictation.device";
const eventName = "servus-dictation-preference";
function subscribe(listener: () => void) {
  const changed = (event: StorageEvent) => {
    if (event.key === key || event.key === deviceKey || event.key === null)
      listener();
  };
  window.addEventListener("storage", changed);
  window.addEventListener(eventName, listener);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener(eventName, listener);
  };
}
export function useDictationPreference() {
  const pinned = useSyncExternalStore(
    subscribe,
    () => readPreference(key) !== "false",
  );
  const deviceId = useSyncExternalStore(subscribe, () =>
    readPreference(deviceKey, ""),
  );
  return {
    pinned,
    deviceId,
    setDeviceId: (value: string) => {
      localStorage.setItem(deviceKey, value);
      window.dispatchEvent(new Event(eventName));
    },
    setPinned: (value: boolean) => {
      localStorage.setItem(key, String(value));
      window.dispatchEvent(new Event(eventName));
    },
  };
}

export function languageName(code: string | null) {
  if (!code) return t("No speech detected");
  try {
    return (
      new Intl.DisplayNames([getLocale()], {
        type: "language",
      }).of(code) || code
    );
  } catch {
    return code;
  }
}
