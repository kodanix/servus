import { serverText } from "../../shared/i18n/messages";
import { statusLabel } from "../../shared/lib/status";
import { t } from "../../shared/i18n";
import { LoaderCircle, X } from "lucide-react";
import { useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import type { Job } from "../../shared/api/types";
import { Modal } from "../../shared/ui/Modal";

export function TaskStatus({
  jobs,
  refresh,
}: {
  jobs: Job[];
  refresh: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState<string | null>(null);
  async function cancel(id: string) {
    setCancelling(id);
    setError("");
    try {
      await api(`/jobs/${id}/cancel`, {});
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setCancelling(null);
    }
  }
  return (
    <>
      {!!jobs.length && (
        <button
          className="task-status icon-button"
          aria-label={t("Tasks in progress")}
          title={t("Tasks in progress")}
          onClick={() => setOpen(true)}
        >
          <LoaderCircle size={18} className="spin" aria-hidden="true" />
          <span className="sr-only" role="status">
            {jobs.length}
            {t(" tasks in progress")}
          </span>
        </button>
      )}
      {open && (
        <Modal title={t("Current tasks")} onClose={() => setOpen(false)}>
          {error && (
            <p className="error-inline" role="alert">
              {error}
            </p>
          )}
          <div className="current-tasks">
            {!jobs.length && (
              <p className="muted">{t("All tasks have finished.")}</p>
            )}
            {jobs.map((job) => (
              <section key={job.id} className="current-task">
                <div>
                  <strong>{serverText(job.title)}</strong>
                  <span>
                    {job.message
                      ? serverText(job.message)
                      : statusLabel(job.status)}
                  </span>
                </div>
                <button
                  className="icon-button"
                  aria-label={t("Cancel {value0}", {
                    value0: serverText(job.title),
                  })}
                  title={t("Cancel task")}
                  disabled={cancelling === job.id}
                  onClick={() => void cancel(job.id)}
                >
                  <X size={17} />
                </button>
                <progress
                  max={100}
                  value={job.progress}
                  aria-label={t("{value0} progress", {
                    value0: serverText(job.title),
                  })}
                />
              </section>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
