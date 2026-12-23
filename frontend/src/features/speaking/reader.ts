import { useSyncExternalStore } from "react";
import { apiResponse, errorMessage } from "../../shared/api/client";
import { getLocale, t } from "../../shared/i18n";

export type Reading = {
  /** What is being read, such as the id of a message. */
  id: string;
  state: "preparing" | "playing" | "failed";
  error?: string;
} | null;

let reading: Reading = null;
let current: { controller: AbortController; audio: HTMLAudioElement } | null =
  null;
const listeners = new Set<() => void>();

function publish(next: Reading) {
  reading = next;
  listeners.forEach((listener) => listener());
}

/** With an id only when that text is the one being read. */
export function stopReading(id?: string) {
  if (id !== undefined && reading?.id !== id) return;
  const playing = current;
  current = null;
  playing?.controller.abort();
  playing?.audio.pause();
  publish(null);
}

/** Reads a text aloud, part by part, so that the first words come quickly. Only one at a time. */
export async function readAloud(id: string, text: string) {
  stopReading();
  const controller = new AbortController();
  const audio = new Audio();
  const mine = { controller, audio };
  current = mine;
  publish({ id, state: "preparing" });
  const fetchPart = async (
    part: number,
  ): Promise<{ sound: Blob; parts: number }> => {
    const response = await apiResponse(
      "/speaking/say",
      { text, part, language: getLocale().split("-")[0] },
      "POST",
      controller.signal,
    );
    return {
      sound: await response.blob(),
      parts: Number(response.headers.get("X-Servus-Parts")) || 1,
    };
  };
  try {
    let next: ReturnType<typeof fetchPart> | null = fetchPart(0);
    for (let part = 0; next && current === mine; part += 1) {
      const { sound, parts }: { sound: Blob; parts: number } = await next;
      next = part + 1 < parts ? fetchPart(part + 1) : null;
      // A failure while this part still plays is reported when its turn comes.
      next?.catch(() => {});
      if (current !== mine) return;
      const url = URL.createObjectURL(sound);
      try {
        await new Promise<void>((resolve, reject) => {
          audio.onended = () => resolve();
          audio.onpause = () => {
            if (current !== mine) resolve();
          };
          audio.onerror = () =>
            reject(new Error(t("The sound could not be played.")));
          audio.src = url;
          audio.play().then(() => {
            if (current === mine) publish({ id, state: "playing" });
          }, reject);
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    if (current === mine) stopReading();
  } catch (cause) {
    if (current !== mine) return;
    current = null;
    controller.abort();
    publish({ id, state: "failed", error: errorMessage(cause) });
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useReading = () => useSyncExternalStore(subscribe, () => reading);
