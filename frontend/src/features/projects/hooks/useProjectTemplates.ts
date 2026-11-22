import { t } from "../../../shared/i18n";
import { useSyncExternalStore } from "react";
import { api, ApiError } from "../../../shared/api/client";
import type { ProjectTemplateResponse } from "../../../shared/api/generated";
import { createResource } from "../../../shared/api/resource";

const templates = createResource(
  async (signal) => {
    try {
      return await api<ProjectTemplateResponse[]>(
        "/projects/templates",
        undefined,
        "GET",
        signal,
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        throw new Error(
          t(
            "Restart Servus to finish loading this update, then try again. The running server does not have project templates yet.",
          ),
        );
      }
      throw error;
    }
  },
  [] as ProjectTemplateResponse[],
  60_000,
);

export function useProjectTemplates() {
  const snapshot = useSyncExternalStore(
    templates.subscribe,
    templates.getSnapshot,
  );
  return { ...snapshot, retry: () => void templates.refresh().catch(() => {}) };
}
