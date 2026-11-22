import { t } from "../../../shared/i18n";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../../shared/api/client";
import type { Output } from "../../../shared/api/types";
import { imagesApi } from "../api";
import type { ImageAction } from "./useImageActions";

/** Own gallery mutations and reject stale responses after selection or favorite changes. */
export function useProjectGallery(
  projectId: string | null,
  onChanged: () => Promise<void>,
  setError: (message: string) => void,
) {
  const [outputs, setOutputs] = useState<Output[]>([]);
  const [outputsLoading, setOutputsLoading] = useState(false);
  const [preview, setPreview] = useState<Output | null>(null);
  const [favoriteBusy, setFavoriteBusy] = useState<Set<string>>(new Set());
  const favoritePending = useRef(new Set<string>());
  const outputEpoch = useRef(0);
  const latestProject = useRef<string | null>(null);
  latestProject.current = projectId;
  useEffect(() => {
    if (!projectId) return;
    let active = true;
    setOutputsLoading(true);
    imagesApi
      .list(projectId)
      .then((images) => {
        if (active) setOutputs(images);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err));
      })
      .finally(() => {
        if (active) setOutputsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId]);
  async function toggleFavorite(output: Output) {
    if (favoritePending.current.has(output.id)) return;
    favoritePending.current.add(output.id);
    setFavoriteBusy(new Set(favoritePending.current));
    outputEpoch.current++;
    try {
      const updated = await imagesApi.favorite(output.id, !output.favorite);
      setOutputs((value) =>
        value.map((item) => (item.id === updated.id ? updated : item)),
      );
      setPreview((value) => (value?.id === updated.id ? updated : value));
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      outputEpoch.current++;
      favoritePending.current.delete(output.id);
      setFavoriteBusy(new Set(favoritePending.current));
    }
  }
  async function bulkImages(action: ImageAction, ids: string[]) {
    const owner = projectId;
    if (!owner || favoritePending.current.size)
      throw new Error(t("Wait for the current image update to finish."));
    ids.forEach((id) => favoritePending.current.add(id));
    setFavoriteBusy(new Set(favoritePending.current));
    outputEpoch.current++;
    try {
      const result =
        action === "delete"
          ? await api<{ message: string }>(
              `/projects/${owner}/outputs/delete`,
              { ids, confirmation: `DELETE ${ids.length}` },
            )
          : await api(
              `/projects/${owner}/outputs/favorites`,
              { ids, favorite: action === "favorite" },
              "PUT",
            );
      // Finish workspace refresh while selection is still locked, then publish the final gallery state.
      await onChanged();
      const next = await imagesApi.list(owner);
      if (latestProject.current === owner) {
        setOutputs(next);
        setPreview((current) =>
          current ? next.find((item) => item.id === current.id) || null : null,
        );
      }
      return action === "delete"
        ? (result as { message: string }).message
        : `${ids.length} images ${action === "favorite" ? t("added to") : t("removed from")} favorites.`;
    } finally {
      ids.forEach((id) => favoritePending.current.delete(id));
      setFavoriteBusy(new Set(favoritePending.current));
      outputEpoch.current++;
    }
  }
  async function refreshOutputs() {
    const current = latestProject.current;
    if (!current) return;
    const epoch = outputEpoch.current;
    const images = await imagesApi.list(current);
    if (
      latestProject.current === current &&
      outputEpoch.current === epoch &&
      !favoritePending.current.size
    )
      setOutputs(images);
  }
  return {
    outputs,
    setOutputs,
    outputsLoading,
    preview,
    setPreview,
    favoriteBusy,
    favoritePending,
    outputEpoch,
    latestProject,
    toggleFavorite,
    bulkImages,
    refreshOutputs,
  };
}
