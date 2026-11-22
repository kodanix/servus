import { t } from "../../shared/i18n";
import { useEffect, useState } from "react";
import { Copy, Download, RotateCcw, X } from "lucide-react";
import { api, errorMessage } from "../../shared/api/client";
import { useJobs } from "../../shared/api/resources";
import { formatBytes } from "../../shared/lib/format";
import { useAsyncAction } from "../../shared/hooks/useAsyncAction";
import "./web.css";

export type ProjectFile = {
  id: string;
  name: string;
  path: string;
  status: string;
  size_bytes: number;
  download_url?: string;
  job_id?: string;
  job?: { id: string; status: string; progress: number; message: string };
};
export function DownloadLink({ file }: { file: ProjectFile }) {
  return file.status === "completed" &&
    /^\/api\/web\/files\/[a-f0-9]+\/content$/.test(file.download_url || "") ? (
    <a className="button secondary" href={file.download_url}>
      <Download size={14} />
      {file.name} <small>{formatBytes(file.size_bytes)}</small>
    </a>
  ) : null;
}

export function ProjectDownloads({ projectId }: { projectId: string }) {
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const { data: jobs } = useJobs();
  const { busy, error, setError, perform } = useAsyncAction({});
  useEffect(() => {
    let alive = true;
    setFiles([]);
    const refresh = () =>
      api<ProjectFile[]>(`/web/projects/${projectId}/files`)
        .then((items) => {
          if (alive) setFiles(items);
        })
        .catch((e) => {
          if (alive) setError(errorMessage(e));
        });
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [projectId]);
  return (
    <div className="project-downloads">
      <strong>{t("Project downloads")}</strong>
      {!files.length && (
        <p className="field-hint">
          {t(
            "Files downloaded by the assistant appear here and in this project's downloads folder.",
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="error-inline">
          {error}
        </p>
      )}
      {files.map((file) => {
        const job = jobs.find((item) => item.id === file.job_id) || file.job;
        const active = job && ["queued", "running"].includes(job.status);
        return (
          <div className="project-download" key={file.id}>
            <div>
              <strong>{file.name}</strong>
              <small>
                {job?.message || file.status} · {formatBytes(file.size_bytes)}
              </small>
            </div>
            {active && (
              <progress
                aria-label={t("Downloading {value0}", { value0: file.name })}
                value={job.progress}
                max={100}
              />
            )}
            <div className="web-file-actions">
              <DownloadLink file={file} />
              <button
                type="button"
                className="icon-button"
                aria-label={t("Copy path for {value0}", { value0: file.name })}
                title={file.path}
                onClick={() =>
                  void perform(() => navigator.clipboard.writeText(file.path))
                }
              >
                <Copy size={14} />
              </button>
              {active && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() =>
                    void perform(async () => {
                      await api(`/jobs/${job.id}/cancel`, {});
                    })
                  }
                >
                  <X size={14} />
                  {t("Cancel")}
                </button>
              )}
              {!active &&
                job &&
                ["failed", "cancelled"].includes(job.status) && (
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy}
                    onClick={() =>
                      void perform(async () => {
                        await api(`/jobs/${job.id}/retry`, {});
                      })
                    }
                  >
                    <RotateCcw size={14} />
                    {t("Retry")}
                  </button>
                )}
            </div>
            <details>
              <summary>{t("File path")}</summary>
              <code>{file.path}</code>
            </details>
          </div>
        );
      })}
    </div>
  );
}
