import { t } from "../../shared/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { jobsResource, useJobs } from "../../shared/api/resources";
import { downloadOf, ModelCard, type Fit } from "./components/ModelCard";
import "./gallery.css";

export type GalleryModel = {
  key: string;
  repo: string;
  filename: string;
  size_bytes: number;
  license: string;
  source: string;
  fit: Fit;
  recommended: boolean;
  unfiltered: boolean;
  installed_id: string | null;
};

const details = (key: string) =>
  ({
    "qwen3-0.6b-unfiltered": {
      title: t("Qwen3 0.6B Unfiltered"),
      summary: t("Fastest. For short questions on older computers."),
    },
    "qwen3-1.7b-unfiltered": {
      title: t("Qwen3 1.7B Unfiltered"),
      summary: t("Quick everyday helper."),
    },
    "qwen3-4b-unfiltered": {
      title: t("Qwen3 4B Unfiltered"),
      summary: t("Capable agent for most computers."),
    },
    "qwen3-8b-unfiltered": {
      title: t("Qwen3 8B Unfiltered"),
      summary: t("Smarter agent. Best with a graphics card."),
    },
    "qwen3-14b-unfiltered": {
      title: t("Qwen3 14B Unfiltered"),
      summary: t("Smartest agent. Needs a strong graphics card."),
    },
  })[key];

const downloading = (status: string) =>
  ["queued", "running", "reconciling"].includes(status);

/** One-click downloads of tested, free chat models, rated for this computer. */
export function ChatModelGallery({
  onChanged,
  onUse,
  compact = false,
  hideInstalled = false,
  refresh = 0,
}: {
  onChanged?: () => void;
  onUse?: (id: string) => void;
  compact?: boolean;
  hideInstalled?: boolean;
  /** Change this number to read the list again, for example after a model is removed. */
  refresh?: number;
}) {
  const [items, setItems] = useState<GalleryModel[] | null>(null);
  const [starting, setStarting] = useState("");
  const [error, setError] = useState("");
  const jobs = useJobs().data.filter(
    (job) => job.kind === "text-download" && downloading(job.status),
  );
  const load = useCallback(async () => {
    try {
      setItems(await api<GalleryModel[]>("/text/models/recommended"));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  const active = jobs.length;
  const previous = useRef(0);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  useEffect(() => {
    // Reload whenever a download starts or finishes so "Installed" appears on its own.
    const finished = active < previous.current;
    previous.current = active;
    void load().then(() => {
      if (finished) changed.current?.();
    });
  }, [active, load, refresh]);
  async function download(item: GalleryModel) {
    setStarting(item.key);
    setError("");
    try {
      await api("/text/models/hub", {
        source: item.source,
        filename: item.filename,
      });
      await jobsResource.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setStarting("");
    }
  }
  if (!items)
    return error ? (
      <p className="error-inline" role="alert">
        {error}
      </p>
    ) : (
      <p className="muted">{t("Looking for models that fit your computer…")}</p>
    );
  const shown = items.filter((item) => !hideInstalled || !item.installed_id);
  if (!shown.length)
    return (
      <p className="muted">{t("You already have every recommended model.")}</p>
    );
  return (
    <>
      <ul
        className={`chat-model-gallery${compact ? " compact" : ""}`}
        aria-label={t("Models you can download")}
      >
        {shown.map((item) => {
          const info = details(item.key);
          if (!info) return null;
          return (
            <ModelCard
              key={item.key}
              title={info.title}
              summary={info.summary}
              size={item.size_bytes}
              fit={item.fit}
              recommended={item.recommended}
              note={item.unfiltered ? t("No content filter") : undefined}
              installed={!!item.installed_id}
              starting={starting === item.key}
              job={downloadOf(jobs, item.filename)}
              onDownload={() => void download(item)}
              action={
                onUse && (
                  <button
                    className="button secondary small"
                    onClick={() => onUse(item.installed_id!)}
                  >
                    {t("Use")}
                  </button>
                )
              }
            />
          );
        })}
      </ul>
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
