import { getLocale, t } from "../../shared/i18n";
import { serverText } from "../../shared/i18n/messages";
import {
  CheckCircle2,
  Clock3,
  Download,
  ExternalLink,
  LoaderCircle,
  RotateCcw,
  Square,
} from "lucide-react";
import { useState } from "react";
import { apiBlob } from "../../shared/api/client";
import { downloadBlob } from "../../shared/lib/download";
import { statusLabel } from "../../shared/lib/status";

import { CopyButton } from "../../shared/ui/CopyButton";
import { Select } from "../../shared/ui/Select";
import { MessageMarkdown } from "../chat/components/MessageMarkdown";
import type { TaskNavigation, TaskRun } from "./types";

export function TaskResult({
  run,
  onCancel,
  onRetry,
  onError,
  onNavigate,
}: {
  run: TaskRun;
  onCancel: () => void;
  onRetry: () => void;
  onError: (error: unknown) => void;
  onNavigate?: TaskNavigation;
}) {
  const [format, setFormat] = useState("md");
  const active = ["queued", "running"].includes(run.status);
  const output = run.result?.text;
  async function exportResult() {
    try {
      downloadBlob(
        await apiBlob(`/tasks/runs/${run.id}/export?format=${format}`),
        `${run.name.replace(/[<>:"/\\|?*]/g, "-")}.${format}`,
      );
    } catch (error) {
      onError(error);
    }
  }
  return (
    <article className="task-result">
      <header>
        <div>
          <strong>{run.name}</strong>
          <time>{new Date(run.created_at).toLocaleString(getLocale())}</time>
        </div>
        <span className={`saved-task-status ${run.status}`}>
          {active ? (
            <LoaderCircle size={15} className="spin" />
          ) : run.status === "completed" ? (
            <CheckCircle2 size={15} />
          ) : (
            <Clock3 size={15} />
          )}
          {statusLabel(run.status)}
        </span>
      </header>
      {active && (
        <>
          <progress
            aria-label={t("Task progress")}
            max={100}
            value={run.progress || 0}
          />
          <p className="muted" role="status">
            {serverText(run.message || "Preparing task")}
          </p>
          <button className="button secondary" onClick={onCancel}>
            <Square size={14} />
            {t("Stop")}
          </button>
        </>
      )}
      {!active && run.status !== "completed" && (
        <div className="task-error" role="status">
          <p>{serverText(run.message || "This task did not finish.")}</p>
          {["failed", "cancelled"].includes(run.status) &&
            !run.automation_run_id && (
              <button className="button secondary" onClick={onRetry}>
                <RotateCcw size={15} />
                {t("Try again")}
              </button>
            )}
          {run.status === "outcome_unknown" && (
            <p>
              {t(
                "This may already have been done. Please look before you start it again.",
              )}
            </p>
          )}
        </div>
      )}
      {output && (
        <>
          <div className="task-result-actions">
            <CopyButton value={output} label={t("Copy result")} />
            <Select
              aria-label={t("File type")}
              value={format}
              onValueChange={setFormat}
            >
              <option value="md">Markdown</option>
              <option value="txt">{t("Plain text")}</option>
              <option value="docx">Word</option>
              <option value="pdf">PDF</option>
            </Select>
            <button
              className="button secondary"
              onClick={() => void exportResult()}
            >
              <Download size={15} />
              {t("Save as file")}
            </button>
          </div>
          <div className="task-result-content">
            <MessageMarkdown content={output} />
          </div>
        </>
      )}
      {!!run.sources?.length && (
        <details className="task-result-sources">
          <summary>
            {t("Sources used ({count})", { count: run.sources.length })}
          </summary>
          {run.sources.map((source, index) => (
            <div key={`${source.document_id || source.name}:${index}`}>
              <strong>
                {source.citation} {source.name}
              </strong>
              <span>{source.locator}</span>
              {source.source_url?.startsWith("/api/") && (
                <a href={source.source_url} download>
                  {t("Open source")}
                  <ExternalLink size={12} />
                </a>
              )}
            </div>
          ))}
        </details>
      )}
      {run.automation_run_id && onNavigate && (
        <button
          className="button secondary"
          onClick={() => onNavigate("automation-run", run.automation_run_id!)}
        >
          <ExternalLink size={15} />
          {t("Open automation results")}
        </button>
      )}
    </article>
  );
}
