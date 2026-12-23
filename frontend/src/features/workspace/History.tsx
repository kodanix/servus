import {
  CircleCheck,
  CircleSlash,
  Clock,
  LoaderCircle,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { api, errorMessage } from "../../shared/api/client";
import type { Job } from "../../shared/api/types";
import { isActive } from "../../shared/api/types";
import { getLocale, t } from "../../shared/i18n";
import { serverText } from "../../shared/i18n/messages";
import { statusLabel } from "../../shared/lib/status";
import { EmptyState } from "../../shared/ui/EmptyState";
import { Modal } from "../../shared/ui/Modal";
import "./operations.css";

export type ActivityJob = Job & {
  lane?: string;
  can_retry: boolean;
  interrupted?: boolean;
  payload?: { requires_token?: boolean; chat_id?: string };
  result?: Record<string, unknown>;
};
type Filter = "all" | "active" | "download" | "failed";

/** Everything Servus did, newest first. A failed step can be tried again from here. */
export function History({ onOpen }: { onOpen: (job: ActivityJob) => void }) {
  const [jobs, setJobs] = useState<ActivityJob[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [limit, setLimit] = useState(30);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<ActivityJob | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      api<ActivityJob[]>("/activity")
        .then((result) => alive && setJobs(result))
        .catch((e) => alive && setError(errorMessage(e)));
    void refresh();
    const timer = setInterval(() => void refresh(), 1500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const again = async (job: ActivityJob) => {
    if (
      await run(() => api(`/jobs/${job.id}/retry`, { token: token || null }))
    ) {
      setRetry(null);
      setToken("");
    }
  };
  const visible = (jobs || []).filter((job) =>
    filter === "all"
      ? true
      : filter === "active"
        ? isActive(job)
        : filter === "download"
          ? job.lane === "download"
          : job.status === "failed",
  );
  const filters: [Filter, string][] = [
    ["all", t("Everything")],
    ["active", t("Running")],
    ["download", t("Downloads")],
    ["failed", t("Did not work")],
  ];
  return (
    <>
      <div className="chip-row" role="group" aria-label={t("Show")}>
        {filters.map(([id, name]) => (
          <button
            key={id}
            className="chip"
            aria-pressed={filter === id}
            onClick={() => {
              setFilter(id);
              setLimit(30);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {error && !retry && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      {jobs && !visible.length && (
        <EmptyState
          title={t("Nothing here yet")}
          text={t("Downloads, answers and pictures appear here.")}
        />
      )}
      <ul className="history-list">
        {visible.slice(0, limit).map((job) => (
          <li key={job.id} data-status={job.status}>
            <StatusIcon job={job} />
            <div>
              <strong>{serverText(job.title)}</strong>
              <p>
                {statusLabel(job.status)}
                {job.message && job.status !== "completed"
                  ? `: ${serverText(job.message)}`
                  : ""}
              </p>
              {isActive(job) && (
                <progress
                  max={100}
                  value={job.progress}
                  aria-label={t("{value0} progress", {
                    value0: serverText(job.title),
                  })}
                />
              )}
            </div>
            <time dateTime={job.created_at}>
              {new Date(job.created_at).toLocaleString(getLocale(), {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </time>
            <span className="history-actions">
              {isActive(job) ? (
                <button
                  className="button secondary"
                  onClick={() =>
                    void run(() => api(`/jobs/${job.id}/cancel`, {}))
                  }
                >
                  {t("Stop")}
                </button>
              ) : (
                <>
                  {job.can_retry && (
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() =>
                        job.payload?.requires_token
                          ? setRetry(job)
                          : void again(job)
                      }
                    >
                      <RotateCcw size={15} />
                      {t("Try again")}
                    </button>
                  )}
                  {(job.result || job.project_id || job.payload?.chat_id) && (
                    <button
                      className="button secondary"
                      onClick={() => onOpen(job)}
                    >
                      {t("Open")}
                    </button>
                  )}
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      {visible.length > limit && (
        <button
          className="button secondary"
          onClick={() => setLimit(limit + 50)}
        >
          {t("Show more")}
        </button>
      )}
      {retry && (
        <Modal title={t("Try again")} onClose={() => setRetry(null)}>
          <form
            className="form-stack"
            onSubmit={(event) => {
              event.preventDefault();
              void again(retry);
            }}
          >
            <p>{retry.title}</p>
            <label>
              {t("Hugging Face read token")}
              <input
                type="password"
                autoComplete="off"
                required
                value={token}
                onChange={(event) => setToken(event.target.value)}
              />
            </label>
            {error && (
              <p className="error-inline" role="alert">
                {error}
              </p>
            )}
            <button className="button primary" disabled={busy || !token}>
              {t("Try again")}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}

function StatusIcon({ job }: { job: ActivityJob }) {
  const icons: Record<string, ReactNode> = {
    completed: <CircleCheck />,
    failed: <TriangleAlert />,
    cancelled: <CircleSlash />,
    running: <LoaderCircle className="spin" />,
  };
  return (
    <span className="history-icon" aria-hidden="true">
      {icons[job.status] || <Clock />}
    </span>
  );
}
