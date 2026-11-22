import { serverText } from "../i18n/messages";
import { useSyncExternalStore } from "react";
import { api } from "./client";
import type { JobResponse, RuntimeResponse } from "./generated";
import { createResource } from "./resource";
import type { Job } from "./types";
import type { LiveHardware } from "./hardware";
import { changed, subscribeChanges } from "./changes";

export function normalizeJob(value: JobResponse): Job {
  return {
    ...value,
    message: serverText(value.message),
    project_id: value.project_id ?? null,
    output_ids: value.output_ids ?? [],
    dismissed: value.dismissed === true,
  };
}

export const jobsResource = createResource(
  async (signal) =>
    (await api<JobResponse[]>("/jobs", undefined, "GET", signal)).map(
      normalizeJob,
    ),
  [] as Job[],
  0,
  (invalidate) =>
    subscribeChanges((change) => {
      if (changed(change, ["job"])) invalidate();
    }),
);
export const runtimeResource = createResource<RuntimeResponse | null>(
  (signal) => api<RuntimeResponse>("/runtime", undefined, "GET", signal),
  null,
  2000,
);
export const hardwareResource = createResource<LiveHardware | null>(
  (signal) =>
    api<LiveHardware>(
      "/insights/live",
      undefined,
      "GET",
      AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    ),
  null,
  2500,
);

export function useHardware() {
  return useSyncExternalStore(
    hardwareResource.subscribe,
    hardwareResource.getSnapshot,
  );
}

export function useJobs() {
  return useSyncExternalStore(jobsResource.subscribe, jobsResource.getSnapshot);
}
export function useRuntime() {
  return useSyncExternalStore(
    runtimeResource.subscribe,
    runtimeResource.getSnapshot,
  );
}
