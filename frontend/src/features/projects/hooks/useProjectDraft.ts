import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { api, errorMessage } from "../../../shared/api/client";
import {
  emptyGeneration,
  type Generation,
  type Model,
} from "../../../shared/api/types";

/** Serialize draft writes and flush the current edit before a project lifecycle change. */
export function useProjectDraft(
  projectId: string | null,
  models: Model[],
  managedProjectId: string | undefined,
  deletedProjects: RefObject<Set<string>>,
  onError: (message: string) => void,
) {
  const [draft, setDraft] = useState<Generation>(emptyGeneration);
  const draftRef = useRef(draft);
  const timer = useRef<number | undefined>(undefined);
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  draftRef.current = draft;
  const saveProjectDraft = useCallback(
    (id: string, value: Generation) => {
      writes.current = writes.current
        .catch(() => {})
        .then(() => {
          if (!deletedProjects.current.has(id))
            return api(`/projects/${id}/draft`, value, "PUT");
        });
      return writes.current;
    },
    [deletedProjects],
  );
  const cancelDraftSave = useCallback(
    () => window.clearTimeout(timer.current),
    [],
  );
  useEffect(() => {
    if (!draft.model_id) {
      const first = models.find((model) => model.kind === "model");
      if (first) setDraft((value) => ({ ...value, model_id: first.id }));
    }
  }, [models, draft.model_id]);
  useEffect(() => {
    if (!projectId) return;
    timer.current = window.setTimeout(() => {
      void saveProjectDraft(projectId, draft).catch((cause) =>
        onError(`Draft was not saved: ${errorMessage(cause)}`),
      );
    }, 750);
    return cancelDraftSave;
  }, [draft, projectId, saveProjectDraft, cancelDraftSave, onError]);
  async function beforeProjectChange(ids?: string[]) {
    if (
      projectId &&
      (managedProjectId === projectId || ids?.includes(projectId))
    ) {
      cancelDraftSave();
      await saveProjectDraft(projectId, draftRef.current);
    } else await writes.current;
  }
  return {
    draft,
    setDraft,
    draftRef,
    saveProjectDraft,
    beforeProjectChange,
    cancelDraftSave,
  };
}
