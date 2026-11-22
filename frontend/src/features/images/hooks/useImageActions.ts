import { t } from "../../../shared/i18n";
import { useState } from "react";
import { apiBlob, errorMessage } from "../../../shared/api/client";
import type { Output } from "../../../shared/api/types";
import { downloadBlob } from "../../../shared/lib/download";

export type ImageAction = "favorite" | "unfavorite" | "delete";
export function useImageActions(
  projectId: string,
  onMutate: (action: ImageAction, ids: string[]) => Promise<string>,
  onFinished: (ids: string[]) => void,
) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState<Output[] | null>(null);
  async function mutate(action: ImageAction, items: Output[]) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setNotice(
        await onMutate(
          action,
          items.map((item) => item.id),
        ),
      );
      onFinished(items.map((item) => item.id));
      setDeleting(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function download(items: Output[]) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const blob = await apiBlob(`/projects/${projectId}/outputs/export`, {
        ids: items.map((item) => item.id),
      });
      downloadBlob(blob, "servus-images.zip");
      setNotice(
        t("Downloaded {value0} images with prompts and settings in one ZIP.", {
          value0: items.length,
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return {
    busy,
    error,
    notice,
    deleting,
    mutate,
    download,
    reviewDelete: (items: Output[]) => {
      setError("");
      setDeleting([...items]);
    },
    close: () => {
      setDeleting(null);
      setError("");
    },
  };
}
