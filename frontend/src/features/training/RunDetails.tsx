import { serverText } from "../../shared/i18n/messages";
import { statusLabel } from "../../shared/lib/status";
import { t } from "../../shared/i18n";
import {
  Check,
  Download,
  FolderOpen,
  LoaderCircle,
  RotateCcw,
  Sparkles,
  Square,
} from "lucide-react";
import { useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import type { TrainingRun } from "./types";
import { trainingActive } from "./types";

function duration(seconds?: number) {
  if (seconds == null) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
}

export function RunDetails({
  run,
  onUse,
  onRepeat,
  onUpdate,
}: {
  run: TrainingRun;
  onUse: (run: TrainingRun) => void;
  onRepeat: (run: TrainingRun) => void;
  onUpdate: () => void;
}) {
  const [error, setError] = useState("");
  const [stopping, setStopping] = useState(false);
  const active = trainingActive(run);
  const values = run.history || [];
  const min = Math.min(...values.map((point) => point.loss));
  const max = Math.max(...values.map((point) => point.loss));
  const points = values
    .map(
      (point, index) =>
        `${12 + (index / Math.max(values.length - 1, 1)) * 576},${140 - ((point.loss - min) / Math.max(max - min, 0.00001)) * 118}`,
    )
    .join(" ");
  async function cancel() {
    setStopping(true);
    setError("");
    try {
      await api(`/training/runs/${run.id}/cancel`, {});
      onUpdate();
    } catch (error) {
      setStopping(false);
      setError(errorMessage(error));
    }
  }
  return (
    <section className="run-details" aria-label={t("Training run details")}>
      <div className="run-detail-heading">
        <div>
          <p className="eyebrow">
            {run.status === "completed"
              ? t("READY TO CREATE")
              : active
                ? t("YOUR LOCAL TRAINING RUN")
                : t("RUN DETAILS")}
          </p>
          <h2>{run.name}</h2>
        </div>
        <span className={`run-status ${run.status}`}>
          {active && <LoaderCircle className="spin" size={13} />}
          {run.status === "completed" && <Check size={13} />}
          {statusLabel(run.status)}
        </span>
      </div>
      <p
        className={`run-message ${run.status === "failed" ? "error-inline" : "muted"}`}
        role="status"
      >
        {stopping && active
          ? t("Stopping after the current operation; saving finished steps…")
          : serverText(run.message)}
      </p>
      <div
        className="training-progress"
        role="progressbar"
        aria-label={t("Training steps")}
        aria-valuemin={0}
        aria-valuemax={run.config.steps}
        aria-valuenow={run.step}
      >
        <span style={{ width: `${(run.step / run.config.steps) * 100}%` }} />
      </div>
      <div className="run-metrics">
        <div>
          <span>{t("STEPS")}</span>
          <strong>
            {run.step}
            <small> / {run.config.steps}</small>
          </strong>
        </div>
        <div>
          <span>{t("LATEST LOSS")}</span>
          <strong>{run.loss == null ? "—" : run.loss.toFixed(4)}</strong>
        </div>
        <div>
          <span>{t("TRAINING TIME")}</span>
          <strong>{duration(run.elapsed_seconds)}</strong>
        </div>
        <div>
          <span>{t("EST. REMAINING")}</span>
          <strong>{active ? duration(run.eta_seconds) : "—"}</strong>
        </div>
      </div>
      <div className="loss-heading">
        <h3>{t("Training loss")}</h3>
        <span>
          {t("Last ")}
          {values.length}
          {t(" updates")}
        </span>
      </div>
      {values.length > 1 ? (
        <svg
          className="loss-chart"
          viewBox="0 0 600 162"
          role="img"
          aria-label={t("Training loss from {value0} to {value1}", {
            value0: values[0].loss.toFixed(4),
            value1: values[values.length - 1].loss.toFixed(4),
          })}
        >
          <path d="M12 22H588M12 81H588M12 140H588" className="chart-grid" />
          <polyline
            points={points}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        <div className="loss-empty">
          {active
            ? t("The loss curve appears after the first two steps.")
            : t("Not enough steps to display a loss curve.")}
        </div>
      )}
      <p className="field-hint">
        {t(
          "Loss measures training error. Judge the learned style or subject by generating test images.",
        )}
      </p>
      <dl className="run-settings">
        <div>
          <dt>{t("Base model")}</dt>
          <dd>{run.model_name}</dd>
        </div>
        <div>
          <dt>{t("Dataset")}</dt>
          <dd>
            {run.dataset_name} · {run.image_count}
            {t(" images")}
          </dd>
        </div>
        <div>
          <dt>{t("Resolution / rank")}</dt>
          <dd>
            {run.config.resolution}
            {t(" px / ")}
            {run.config.rank}
          </dd>
        </div>
        <div>
          <dt>{t("Learning rate / seed")}</dt>
          <dd>
            {run.config.learning_rate} / {run.config.seed}
          </dd>
        </div>
        {run.checkpoint_path && (
          <div>
            <dt>{t("Saved weights")}</dt>
            <dd>
              {t("Step ")}
              {run.checkpoint_step}
            </dd>
          </div>
        )}
      </dl>
      <div className="run-actions">
        {active ? (
          <button
            className="button secondary"
            disabled={stopping}
            onClick={() => void cancel()}
          >
            <Square size={14} />
            {stopping ? t("Stopping…") : t("Stop training")}
          </button>
        ) : (
          <button className="button secondary" onClick={() => onRepeat(run)}>
            <RotateCcw size={15} />
            {t("Repeat setup")}
          </button>
        )}
        {run.status === "completed" && run.trained_model_id && (
          <button className="button primary" onClick={() => onUse(run)}>
            <Sparkles size={16} />
            {t("Use LoRA")}
          </button>
        )}
        {run.checkpoint_path && (
          <a
            className="button secondary"
            href={`/api/training/runs/${run.id}/weights`}
            download
          >
            <Download size={15} />
            {t("Save weights")}
          </a>
        )}
        <button
          className="text-button"
          onClick={() =>
            void api(`/training/runs/${run.id}/open-folder`, {}).catch(
              (error) => setError(errorMessage(error)),
            )
          }
        >
          <FolderOpen size={15} />
          {t("Open run folder")}
        </button>
      </div>
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
