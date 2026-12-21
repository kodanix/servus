import { t } from "../../shared/i18n";
import { Check, Download, LoaderCircle, Star } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { jobsResource, useJobs } from "../../shared/api/resources";
import { formatBytes } from "../../shared/lib/format";
import "./gallery.css";

export type GalleryModel = {
  key: string;
  repo: string;
  filename: string;
  size_bytes: number;
  license: string;
  source: string;
  fit: "good" | "slow" | "too_large" | "unknown";
  recommended: boolean;
  unfiltered: boolean;
  installed_id: string | null;
};

const details = (key: string) =>
  ({
    "qwen3-0.6b": {
      title: t("Qwen3 0.6B"),
      maker: "Alibaba",
      summary: t(
        "Smallest and quickest. Good for short questions on older computers.",
      ),
    },
    "qwen3-1.7b": {
      title: t("Qwen3 1.7B"),
      maker: "Alibaba",
      summary: t(
        "Everyday helper for writing, summaries and questions. Quick on most computers.",
      ),
    },
    "qwen3-4b": {
      title: t("Qwen3 4B"),
      maker: "Alibaba",
      summary: t(
        "Better answers and reasoning. Works best on a stronger computer.",
      ),
    },
    "granite-4.0-micro": {
      title: t("Granite 4.0 Micro"),
      maker: "IBM",
      summary: t(
        "Dependable for work documents, summaries and step-by-step tasks.",
      ),
    },
    "qwen3-8b": {
      title: t("Qwen3 8B"),
      maker: "Alibaba",
      summary: t(
        "Strong all-rounder for longer, harder questions. Best with a graphics card.",
      ),
    },
    "qwen3-0.6b-unfiltered": {
      title: t("Qwen3 0.6B Unfiltered"),
      maker: t("the community (mlabonne), based on Alibaba's Qwen3"),
      summary: t(
        "Smallest and quickest, and does not refuse requests. Good for short questions on older computers.",
      ),
    },
    "qwen3-1.7b-unfiltered": {
      title: t("Qwen3 1.7B Unfiltered"),
      maker: t("the community (mlabonne), based on Alibaba's Qwen3"),
      summary: t(
        "Everyday helper that does not refuse requests. Quick on most computers.",
      ),
    },
    "qwen3-4b-unfiltered": {
      title: t("Qwen3 4B Unfiltered"),
      maker: t("the community (mlabonne), based on Alibaba's Qwen3"),
      summary: t(
        "Qwen3 4B changed so it does not refuse requests. Answers can be blunt, wrong or unsuitable for children.",
      ),
    },
    "qwen3-8b-unfiltered": {
      title: t("Qwen3 8B Unfiltered"),
      maker: t("the community (mlabonne), based on Alibaba's Qwen3"),
      summary: t(
        "Qwen3 8B changed so it does not refuse requests. Stronger answers; best with a graphics card.",
      ),
    },
    "phi-4": {
      title: t("Phi-4"),
      maker: "Microsoft",
      summary: t(
        "Large, careful model for difficult questions. Needs a powerful computer.",
      ),
    },
  })[key];

const fitText = (fit: GalleryModel["fit"]) =>
  fit === "good"
    ? t("Runs well on this computer")
    : fit === "slow"
      ? t("Works here, but replies will be slow")
      : fit === "too_large"
        ? t("Too large for this computer")
        : "";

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
  const jobFor = (item: GalleryModel) =>
    jobs.find(
      (job) =>
        (job.payload as { request?: { filename?: string } } | null)?.request
          ?.filename === item.filename,
    );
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
          const job = jobFor(item);
          const busy = !!job || starting === item.key;
          return (
            <li
              key={item.key}
              className={item.recommended ? "recommended" : ""}
            >
              <div className="gallery-card-head">
                <strong>{info.title}</strong>
                {item.unfiltered && (
                  <span className="gallery-badge plain">
                    {t("No content filter")}
                  </span>
                )}
                {item.recommended && (
                  <span className="gallery-badge">
                    <Star size={11} />
                    {t("Best for your computer")}
                  </span>
                )}
              </div>
              <p className="gallery-summary">{info.summary}</p>
              <p className="gallery-facts">
                {t("By {value0} · {value1} · free to use", {
                  value0: info.maker,
                  value1: formatBytes(item.size_bytes),
                })}
              </p>
              {item.fit !== "unknown" && (
                <p className={`gallery-fit ${item.fit}`}>{fitText(item.fit)}</p>
              )}
              {item.installed_id ? (
                <div className="gallery-actions">
                  <span className="gallery-installed">
                    <Check size={14} />
                    {t("Installed")}
                  </span>
                  {onUse && (
                    <button
                      className="button secondary"
                      onClick={() => onUse(item.installed_id!)}
                    >
                      {t("Use")}
                    </button>
                  )}
                </div>
              ) : busy ? (
                <div
                  className="gallery-progress"
                  role="progressbar"
                  aria-label={t("Downloading {value0}", { value0: info.title })}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(job?.progress ?? 0)}
                >
                  <span style={{ width: `${job?.progress ?? 0}%` }} />
                  <em>
                    <LoaderCircle size={13} className="spin" />
                    {job?.status === "queued" || !job
                      ? t("Waiting to start…")
                      : t("Downloading… {value0}%", {
                          value0: Math.round(job.progress),
                        })}
                  </em>
                </div>
              ) : (
                <button
                  className={`button ${item.recommended ? "primary" : "secondary"}`}
                  onClick={() => void download(item)}
                  aria-label={t("Download {value0}", { value0: info.title })}
                >
                  <Download size={15} />
                  {item.fit === "too_large"
                    ? t("Download anyway")
                    : t("Download")}
                </button>
              )}
            </li>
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
