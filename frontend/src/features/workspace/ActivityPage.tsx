import { serverText } from "../../shared/i18n/messages";
import { statusLabel } from "../../shared/lib/status";
import { getLocale, t } from "../../shared/i18n";

import { Activity, ArrowUpRight, RotateCcw, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import type { Job } from "../../shared/api/types";
import { isActive } from "../../shared/api/types";
import { Modal } from "../../shared/ui/Modal";
import { Select } from "../../shared/ui/Select";
import { RuntimePanel } from "./RuntimePanel";
import { StorageTools } from "./StorageTools";

export type ActivityJob = Job & {
  lane?: string;
  can_retry: boolean;
  interrupted?: boolean;
  payload?: { requires_token?: boolean; chat_id?: string };
  result?: Record<string, unknown>;
  started_at?: string;
  finished_at?: string;
};
export function ActivityPage({
  onOpen,
  onReturn,
}: {
  onOpen: (job: ActivityJob) => void;
  onReturn: () => void;
}) {
  const [tab, setTab] = useState("tasks"),
    [jobs, setJobs] = useState<ActivityJob[]>([]),
    [filter, setFilter] = useState("all");
  const [error, setError] = useState(""),
    [retry, setRetry] = useState<ActivityJob | null>(null),
    [token, setToken] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      api<ActivityJob[]>("/activity")
        .then((r) => {
          if (alive) setJobs(r);
        })
        .catch((e) => {
          if (alive) setError(errorMessage(e));
        });
    void refresh();
    const timer = setInterval(() => void refresh(), 1500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  async function cancel(id: string) {
    try {
      await api(`/jobs/${id}/cancel`, {});
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  const visible = jobs.filter(
    (j) =>
      filter === "all" ||
      (filter === "active"
        ? isActive(j)
        : filter === "download"
          ? j.lane === "download"
          : j.status === filter),
  );
  return (
    <main className="operations-page">
      <div className="archived-page-banner">
        <span>
          {t(
            "This page is archived. Existing tasks, history and retry controls are kept.",
          )}
        </span>
        <button className="text-button" onClick={onReturn}>
          {t("Back to Workspace tools")}
        </button>
      </div>
      <header className="ops-header">
        <div>
          <p className="eyebrow">{t("YOUR LOCAL WORKSPACE")}</p>
          <h1>
            <Activity size={28} />
            {t("Activity (archived)")}
          </h1>
          <p>
            {t(
              "Keep work moving, manage model memory, and protect your library.",
            )}
          </p>
        </div>
      </header>
      <RuntimePanel />
      <div
        className="ops-tabs"
        role="tablist"
        aria-label={t("Activity sections")}
      >
        {[
          ["tasks", t("Tasks")],
          ["storage", t("Backups & storage")],
        ].map(([id, name]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {name}
          </button>
        ))}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {tab === "storage" ? (
        <StorageTools />
      ) : (
        <section className="ops-card">
          <div className="ops-section-heading">
            <h2>{t("All activity")}</h2>
            <Select
              aria-label={t("Filter activity")}
              value={filter}
              onValueChange={(nextValue) => setFilter(nextValue)}
            >
              {[
                ["all", t("All tasks")],
                ["active", t("Running & queued")],
                ["download", t("Downloads & imports")],
                ["failed", t("Failed")],
                ["completed", t("Completed")],
                ["cancelled", t("Stopped")],
              ].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </div>
          <p className="field-hint">
            {t(
              "Downloads have their own queue. Model tasks run one at a time. Retry starts a new attempt; it does not resume training mid-step.",
            )}
          </p>
          {!visible.length && (
            <div className="ops-empty">
              <Activity size={30} />
              <h3>{t("Nothing here yet")}</h3>
              <p>
                {t(
                  "Your downloads, replies, benchmarks and storage tasks will appear here.",
                )}
              </p>
            </div>
          )}
          {visible.map((job) => (
            <article className={`activity-task ${job.status}`} key={job.id}>
              <div className="activity-task-heading">
                <div>
                  <strong>{job.title}</strong>
                  <small>
                    {job.lane || t("compute")} ·{" "}
                    {new Date(job.created_at).toLocaleString(getLocale())}
                    {job.interrupted ? t(" · interrupted") : ""}
                    {job.parent_job_id ? t(" · assistant subtask") : ""}
                  </small>
                </div>
                <span className="task-status">{statusLabel(job.status)}</span>
              </div>
              <p>{serverText(job.message)}</p>
              {isActive(job) && (
                <progress
                  max={100}
                  value={job.progress}
                  aria-label={t("{value0} progress", { value0: job.title })}
                />
              )}
              <div className="ops-actions">
                {isActive(job) && (
                  <button
                    className="button secondary"
                    onClick={() => void cancel(job.id)}
                  >
                    <Square size={13} />
                    {t("Stop")}
                  </button>
                )}
                {job.can_retry && (
                  <button
                    className="button secondary"
                    onClick={() => {
                      setRetry(job);
                      setToken("");
                    }}
                  >
                    <RotateCcw size={14} />
                    {t("Retry")}
                  </button>
                )}
                {((job.result && typeof job.result === "object") ||
                  job.project_id ||
                  job.payload?.chat_id) && (
                  <button
                    className="button secondary"
                    onClick={() => onOpen(job)}
                  >
                    <ArrowUpRight size={14} />
                    {t("Open result")}
                  </button>
                )}
              </div>
              {job.payload && (
                <details>
                  <summary>{t("Saved inputs")}</summary>
                  <pre>{JSON.stringify(job.payload, null, 2)}</pre>
                </details>
              )}
            </article>
          ))}
        </section>
      )}
      {retry && (
        <Modal title={t("Retry saved task")} onClose={() => setRetry(null)}>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <p>{retry.title}</p>
          <p className="field-hint">
            {t(
              "A new attempt uses the saved inputs. Completed outputs remain. Chat retries open a new branch with Assistant mode off, so previous tool actions are not replayed.",
            )}
          </p>
          {retry.payload?.requires_token && (
            <label>
              {t("Hugging Face read token")}
              <input
                type="password"
                autoComplete="off"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </label>
          )}
          <button
            className="button primary"
            disabled={busy || (!!retry.payload?.requires_token && !token)}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await api(`/jobs/${retry.id}/retry`, { token: token || null });
                setRetry(null);
                setToken("");
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {t("Retry task")}
          </button>
        </Modal>
      )}
    </main>
  );
}
