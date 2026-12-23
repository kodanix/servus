import { useSyncExternalStore } from "react";
import { api } from "../../shared/api/client";
import { createResource } from "../../shared/api/resource";
import type { Job } from "../../shared/api/types";

export type SpeakingStatus = {
  ready: boolean;
  runtime_available: boolean;
  preferences: { voice: string; speed: number };
  voices: string[];
  model_name: string;
  download_bytes: number;
  license: string;
  setup_job: Job | null;
};
export const speakingResource = createResource<SpeakingStatus | null>(
  (signal) => api<SpeakingStatus>("/speaking/status", undefined, "GET", signal),
  null,
  2000,
);
export const useSpeakingStatus = () =>
  useSyncExternalStore(
    speakingResource.subscribe,
    speakingResource.getSnapshot,
  );

export const speakingApi = {
  setup: async () =>
    speakingResource.replace(await api<SpeakingStatus>("/speaking/setup", {})),
  remove: async () =>
    speakingResource.replace(
      await api<SpeakingStatus>("/speaking/model", undefined, "DELETE"),
    ),
  configure: async (preferences: SpeakingStatus["preferences"]) =>
    speakingResource.replace(
      await api<SpeakingStatus>("/speaking/preferences", preferences, "PUT"),
    ),
};
