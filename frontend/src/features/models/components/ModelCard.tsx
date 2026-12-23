import { Check, Download, LoaderCircle, Star } from "lucide-react";
import type { ReactNode } from "react";
import type { Job } from "../../../shared/api/types";
import { t } from "../../../shared/i18n";
import { formatBytes } from "../../../shared/lib/format";

export type Fit = "good" | "slow" | "too_large" | "unknown";

const fitText = (fit: Fit) =>
  fit === "good"
    ? t("Runs well on this computer")
    : fit === "slow"
      ? t("Works here, but replies will be slow")
      : fit === "too_large"
        ? t("Too large for this computer")
        : "";

/** The running download of one exact file, if there is one. */
export const downloadOf = (jobs: Job[], filename: string) =>
  jobs.find(
    (job) =>
      ["download", "text-download"].includes(job.kind) &&
      ["queued", "running", "reconciling"].includes(job.status) &&
      (job.payload as { request?: { filename?: string } } | null)?.request
        ?.filename === filename,
  );

/** "Download", which turns into the progress of that download. */
export function DownloadButton({
  title,
  label,
  size,
  primary,
  starting,
  job,
  onDownload,
}: {
  title: string;
  label?: string;
  /** Written on the button where nothing else says how big it is. */
  size?: number;
  primary?: boolean;
  starting: boolean;
  job?: Job;
  onDownload: () => void;
}) {
  return job || starting ? (
    <div
      className="gallery-progress"
      role="progressbar"
      aria-label={t("Downloading {value0}", { value0: title })}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(job?.progress ?? 0)}
    >
      <span style={{ width: `${job?.progress ?? 0}%` }} />
      <em>
        <LoaderCircle size={14} className="spin" />
        {!job || job.status === "queued"
          ? t("Waiting to start…")
          : t("Downloading… {value0}%", {
              value0: Math.round(job.progress),
            })}
      </em>
    </div>
  ) : (
    <button
      type="button"
      className={`button ${primary ? "primary" : "secondary"}`}
      onClick={onDownload}
      aria-label={t("Download {value0}", { value0: title })}
    >
      <Download size={16} />
      {label || t("Download")}
      {size ? ` (${formatBytes(size)})` : ""}
    </button>
  );
}

/** One model to get, from "Download" over its progress to "Installed". */
export function ModelCard({
  title,
  summary,
  size,
  fit = "unknown",
  recommended,
  badge,
  note,
  installed,
  starting,
  job,
  onDownload,
  action,
}: {
  title: string;
  summary: string;
  size: number;
  fit?: Fit;
  recommended?: boolean;
  /** Why it is recommended. */
  badge?: string;
  /** An honest remark that belongs to the model, such as "No content filter". */
  note?: string;
  installed: boolean;
  starting: boolean;
  job?: Job;
  onDownload: () => void;
  /** Shown once the model is installed. */
  action?: ReactNode;
}) {
  return (
    <li className={recommended ? "recommended" : ""}>
      {recommended && (
        <span className="gallery-badge">
          <Star size={13} fill="currentColor" />
          {badge || t("Best for your computer")}
        </span>
      )}
      <strong>{title}</strong>
      <p className="gallery-summary">{summary}</p>
      <p className="gallery-facts">
        <span>{formatBytes(size)}</span>
        {note && <span>{note}</span>}
      </p>
      {fit !== "unknown" && (
        <p className={`gallery-fit ${fit}`}>{fitText(fit)}</p>
      )}
      {installed ? (
        <div className="gallery-actions">
          <span className="gallery-installed">
            <Check size={16} />
            {t("Installed")}
          </span>
          {action}
        </div>
      ) : (
        <DownloadButton
          title={title}
          primary={recommended}
          label={fit === "too_large" ? t("Download anyway") : undefined}
          starting={starting}
          job={job}
          onDownload={onDownload}
        />
      )}
    </li>
  );
}
