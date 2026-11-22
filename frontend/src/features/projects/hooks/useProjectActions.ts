import { t } from "../../../shared/i18n";
import { projectsApi } from "../api";
import { useState } from "react";
import { api, errorMessage } from "../../../shared/api/client";
import type { Project } from "../../../shared/api/types";

type Review = {
  id: string;
  name: string;
  folder: string;
  preserved_models: string[];
};
export function useProjectActions({
  beforeChange,
  onUpdated,
  onDeleted,
  onFinished,
}: {
  beforeChange: (ids: string[]) => Promise<void>;
  onUpdated: (items: Project[]) => void;
  onDeleted: (id: string) => void;
  onFinished: (ids: string[]) => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState<Project[] | null>(null),
    [review, setReview] = useState<Review[] | null>(null);
  async function change(items: Project[], archive: boolean) {
    setBusy(true);
    setError("");
    setNotice("");
    const updated: Project[] = [],
      failures: string[] = [];
    try {
      await beforeChange(items.map((item) => item.id));
      for (const item of items) {
        try {
          updated.push(
            await projectsApi.update(item.id, { archived: archive }),
          );
        } catch (e) {
          failures.push(`${item.name}: ${errorMessage(e)}`);
        }
      }
      onUpdated(updated);
      onFinished(updated.map((item) => item.id));
      setNotice(
        archive
          ? t("Projects archived: {count}.", { count: updated.length })
          : t("Projects restored: {count}.", { count: updated.length }),
      );
      setError(failures.join("\n"));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function reviewDelete(items: Project[]) {
    setDeleting([...items]);
    setReview(null);
    setError("");
    setBusy(true);
    try {
      setReview(
        await Promise.all(
          items.map((item) => api<Review>(`/projects/${item.id}/deletion`)),
        ),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!deleting || !review) return;
    setBusy(true);
    setError("");
    setNotice("");
    const deleted: string[] = [],
      failures: string[] = [];
    try {
      await beforeChange(deleting.map((item) => item.id));
      for (const item of review) {
        try {
          await api(
            `/projects/${item.id}`,
            { confirmation: item.name },
            "DELETE",
          );
          deleted.push(item.id);
          onDeleted(item.id);
        } catch (e) {
          failures.push(`${item.name}: ${errorMessage(e)}`);
        }
      }
      onFinished(deleted);
      setDeleting(null);
      setReview(null);
      setNotice(
        t("Projects permanently deleted: {count}. Models were kept.", {
          count: deleted.length,
        }),
      );
      setError(failures.join("\n"));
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
    review,
    change,
    reviewDelete,
    remove,
    close: () => {
      setDeleting(null);
      setReview(null);
      setError("");
    },
  };
}
