import { t } from "../../../shared/i18n";
import {
  Download,
  FileJson,
  FolderArchive,
  LoaderCircle,
  Upload,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, apiBlob, errorMessage } from "../../../shared/api/client";
import { downloadBlob, downloadJson } from "../../../shared/lib/download";
import { formatBytes } from "../../../shared/lib/format";
import { Modal } from "../../../shared/ui/Modal";
import { Select } from "../../../shared/ui/Select";
import type { Workflow } from "../types";
import { cleanWorkflow } from "../workflow";
import "./packages.css";

type Choice = { id: string; name: string };
type Preview = {
  id: string;
  name: string;
  status: string;
  message: string;
  progress: number;
  progress_message: string;
  workflow_id?: string;
  job_id?: string;
  requirements: {
    id: string;
    name: string;
    kind: string;
    state: string;
    license: string;
    size_bytes?: number;
    selected_id?: string;
    choices: Choice[];
    source: { type: string; repo?: string; revision?: string };
  }[];
  bindings: {
    id: string;
    name: string;
    type: string;
    selected_id?: string;
    choices: Choice[];
  }[];
  definitions: { id: string; name: string; kind: string; content: unknown }[];
  files: { name: string; bytes: number }[];
  download_bytes: number;
  unknown_download_sizes: number;
  resolution: string;
};

function asBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(new Error(t("This workflow file could not be read.")));
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.readAsDataURL(file);
  });
}

export function WorkflowSharing({
  mode,
  file,
  workflow,
  workflowId,
  onClose,
  onImported,
}: {
  mode: "import" | "export";
  file?: File;
  workflow: Workflow;
  workflowId?: string;
  onClose: () => void;
  onImported: (workflow: Workflow) => Promise<void>;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, setPending] = useState<Preview[]>([]);
  const [bindings, setBindings] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const choose = (value: Preview) => {
    setPreview(value);
    setBindings(
      Object.fromEntries(
        [...value.requirements, ...value.bindings]
          .filter((r) => r.selected_id)
          .map((r) => [r.id, r.selected_id!]),
      ),
    );
  };
  const read = async (value: File) => {
    setBusy(true);
    setError("");
    try {
      if (value.size > 16 * 1024 * 1024)
        throw new Error(
          t(
            "Choose a workflow smaller than 16 MiB. Share model download references instead of weight files.",
          ),
        );
      const result = await api<Preview | { legacy: true; workflow: Workflow }>(
        "/automation-packages/preview",
        { content: await asBase64(value), filename: value.name },
      );
      if (!alive.current) return;
      if ("legacy" in result) {
        const saved = await api<Workflow>("/automations", result.workflow);
        await onImported(saved);
        onClose();
      } else choose(result);
    } catch (e) {
      if (alive.current) setError(errorMessage(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  useEffect(() => {
    if (mode !== "import") return;
    if (file) void read(file);
    else
      void api<Preview[]>("/automation-packages")
        .then((values) => {
          if (alive.current) setPending(values);
        })
        .catch((e) => {
          if (alive.current) setError(errorMessage(e));
        });
  }, []);
  useEffect(() => {
    if (!preview || preview.status !== "preparing") return;
    let stopped = false;
    const timer = window.setInterval(() => {
      void api<Preview>(`/automation-packages/${preview.id}`)
        .then((value) => {
          if (!stopped) setPreview(value);
        })
        .catch((e) => {
          if (!stopped) setError(errorMessage(e));
        });
    }, 900);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [preview?.id, preview?.status]);
  const prepare = async (download: boolean) => {
    if (!preview) return;
    setBusy(true);
    setError("");
    try {
      setPreview(
        await api<Preview>(`/automation-packages/${preview.id}/prepare`, {
          bindings,
          download_missing: download,
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const exporting = async (bundle: boolean) => {
    setBusy(true);
    setError("");
    try {
      const blob = await apiBlob("/automation-packages/export", {
        workflow,
        workflow_id: workflowId,
        bundle,
      });
      downloadBlob(
        blob,
        bundle ? "workflow.servusflow" : "workflow.servusflow.json",
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const running = preview?.status === "preparing";
  return (
    <Modal
      title={
        mode === "export" ? t("Share this workflow") : t("Import a workflow")
      }
      onClose={onClose}
      wide
    >
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      {mode === "export" ? (
        <>
          <p className="muted">
            {t(
              "Share the steps and settings. Recipients choose their own project and API connection; compatible models can download automatically.",
            )}
          </p>
          <div className="package-export-options">
            <button
              className="package-option"
              disabled={busy}
              onClick={() => void exporting(false)}
            >
              <FileJson size={25} />
              <strong>{t("Workflow JSON")}</strong>
              <span>
                {t(
                  "A small, readable file with pinned model references. Best for sharing.",
                )}
              </span>
              <span className="text-button">
                <Download size={15} />
                {t(" Download JSON")}
              </span>
            </button>
            <button
              className="package-option"
              disabled={busy}
              onClick={() => void exporting(true)}
            >
              <FolderArchive size={25} />
              <strong>{t("Workflow bundle")}</strong>
              <span>
                {t(
                  "The same locked workflow in an inspectable .servusflow archive.",
                )}
              </span>
              <span className="text-button">
                <Download size={15} />
                {t(" Download bundle")}
              </span>
            </button>
          </div>
          <p className="field-hint">
            {t(
              "Prompts and instructions are included. Credentials, chats, run history and permission grants are excluded. Model weights are referenced, not copied.",
            )}
          </p>
          <details>
            <summary>{t("Legacy format")}</summary>
            <p className="field-hint">
              {t(
                "For an older Servus installation. Local model and project IDs will need reassignment on another PC.",
              )}
            </p>
            <button
              className="button secondary"
              onClick={() => {
                const portable = cleanWorkflow(workflow);
                if (portable.dedicated_environment)
                  for (const node of portable.nodes) {
                    if ("project_id" in node.config)
                      node.config.project_id = "";
                    if ("workspace_id" in node.config)
                      node.config.workspace_id = "";
                  }
                downloadJson(portable, "servus-workflow.json");
              }}
            >
              {t("Download legacy JSON")}
            </button>
          </details>
        </>
      ) : (
        <>
          {!preview ? (
            <>
              <p className="muted">
                {t(
                  "Choose a shared JSON or .servusflow file. Servus checks it before downloading or running anything.",
                )}
              </p>
              <button
                className="package-upload"
                disabled={busy}
                onClick={() => picker.current?.click()}
              >
                {busy ? <LoaderCircle className="spin" /> : <Upload />}
                <strong>{t("Choose workflow file")}</strong>
                <span>{t("JSON or .servusflow · up to 16 MiB")}</span>
              </button>
              {pending.length > 0 && (
                <section className="package-pending">
                  <h3>{t("Recent imports")}</h3>
                  {pending.map((p) => (
                    <button
                      className="package-pending-item"
                      key={p.id}
                      onClick={() => choose(p)}
                    >
                      <span>{p.name}</span>
                      <span>
                        {p.status === "ready" ? t("Open") : t("Continue setup")}{" "}
                        →
                      </span>
                    </button>
                  ))}
                </section>
              )}
            </>
          ) : (
            <>
              <div className="package-summary">
                <span className="eyebrow">{t("WORKFLOW SETUP")}</span>
                <h3>{preview.name}</h3>
                <p>{preview.message}</p>
                <span className="local-pill">
                  {preview.resolution === "locked"
                    ? t("Source lock preserved")
                    : t("Recipe needs preparation")}
                </span>
              </div>
              <div className="package-requirements">
                {preview.requirements.map((item) => (
                  <div className="package-requirement" key={item.id}>
                    <div>
                      <strong>{item.name}</strong>
                      <span className="muted">
                        {item.kind.replaceAll("_", " ")} ·{" "}
                        {item.state === "available"
                          ? t("Already installed")
                          : item.state === "download"
                            ? t("Download required")
                            : t("Choose a local connection or model")}
                      </span>
                      {item.source.repo && (
                        <span className="field-hint">
                          {item.source.repo} ·{" "}
                          {item.source.revision?.slice(0, 12)}
                        </span>
                      )}
                      <span className="field-hint">
                        {item.license} · {formatBytes(item.size_bytes)}
                      </span>
                    </div>
                    {(item.state === "needs_binding" ||
                      item.choices.length > 1) && (
                      <Select
                        aria-label={t("Choose {value0}", { value0: item.name })}
                        disabled={!!running}
                        value={bindings[item.id] || ""}
                        onValueChange={(v) =>
                          setBindings((b) => ({ ...b, [item.id]: v }))
                        }
                      >
                        <option value="">{t("Choose locally")}</option>
                        {item.choices.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </Select>
                    )}
                  </div>
                ))}
              </div>
              {preview.bindings.map((item) => (
                <label key={item.id}>
                  {item.name || t("Choose {value0}", { value0: item.type })}
                  <Select
                    aria-label={t("Workflow {value0} binding", {
                      value0: item.type,
                    })}
                    disabled={!!running}
                    value={bindings[item.id] || ""}
                    onValueChange={(v) =>
                      setBindings((b) => ({ ...b, [item.id]: v }))
                    }
                  >
                    <option value="">
                      {t("Choose ")}
                      {item.type}
                    </option>
                    {item.choices.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                  {!item.choices.length && (
                    <span className="field-hint">
                      {t("Create a ")}
                      {item.type}
                      {t(" in Servus, then reopen this setup.")}
                    </span>
                  )}
                </label>
              ))}
              {preview.definitions.length > 0 && (
                <details>
                  <summary>
                    {preview.definitions.length}
                    {t(" included definitions")}
                  </summary>
                  {preview.definitions.map((d) => (
                    <details key={d.id}>
                      <summary>
                        {d.name} · {d.kind}
                        {t(" · imported inactive")}
                      </summary>
                      <pre className="package-definition">
                        {typeof d.content === "string"
                          ? d.content
                          : JSON.stringify(d.content, null, 2)}
                      </pre>
                    </details>
                  ))}
                </details>
              )}
              {preview.files.length > 0 && (
                <details>
                  <summary>
                    {preview.files.length}
                    {t(" included files")}
                  </summary>
                  {preview.files.map((f) => (
                    <p key={f.name}>
                      {f.name} · {formatBytes(f.bytes)}
                    </p>
                  ))}
                </details>
              )}
              {running ? (
                <div role="status">
                  <progress
                    max={100}
                    value={preview.progress}
                    aria-label={t("Workflow preparation progress")}
                  />
                  <p>
                    <LoaderCircle size={16} className="spin" />
                    {t(" Preparing dependencies. ")}
                    {preview.progress_message}
                    {t(" You can close this panel and return to it.")}
                  </p>
                </div>
              ) : preview.status === "ready" && preview.workflow_id ? (
                <button
                  className="button primary"
                  onClick={() =>
                    void api<Workflow[]>("/automations")
                      .then(async (all) => {
                        const w = all.find((w) => w.id === preview.workflow_id);
                        if (w) {
                          await onImported(w);
                          onClose();
                        }
                      })
                      .catch((e) => setError(errorMessage(e)))
                  }
                >
                  {t("Open imported workflow")}
                </button>
              ) : (
                <>
                  <p className="field-hint">
                    {t("Downloads: ")}
                    {formatBytes(preview.download_bytes)}
                    {preview.unknown_download_sizes
                      ? t(" + {value0} sizes not reported", {
                          value0: preview.unknown_download_sizes,
                        })
                      : ""}
                    {t(
                      ". Shared model files stay in your library. Importing never starts the workflow.",
                    )}
                  </p>
                  <div className="modal-actions">
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() => void prepare(false)}
                    >
                      {t("Import only")}
                    </button>
                    <button
                      className="button primary"
                      disabled={busy}
                      onClick={() => void prepare(true)}
                    >
                      {busy ? t("Preparing…") : t("Prepare and import")}
                    </button>
                  </div>
                </>
              )}
              {running && (
                <button
                  className="button secondary"
                  onClick={() =>
                    void api(`/automation-packages/${preview.id}/cancel`, {})
                      .then(() =>
                        setPreview({
                          ...preview,
                          status: "needs_setup",
                          message: t(
                            "Stopping preparation. Completed downloads are kept.",
                          ),
                        }),
                      )
                      .catch((e) => setError(errorMessage(e)))
                  }
                >
                  {t("Stop preparation")}
                </button>
              )}
              <button
                className="text-button"
                onClick={() =>
                  void apiBlob(`/automation-packages/${preview.id}/source`)
                    .then((blob) => downloadBlob(blob, "source.servusflow"))
                    .catch((e) => setError(errorMessage(e)))
                }
              >
                <Download size={14} />
                {t(" Download original package")}
              </button>
            </>
          )}
          <input
            className="sr-only"
            ref={picker}
            type="file"
            accept=".json,.servusflow,application/json,application/zip"
            aria-label={t("Shared workflow file")}
            onChange={(e) => {
              const selected = e.target.files?.[0];
              if (selected) void read(selected);
              e.target.value = "";
            }}
          />
        </>
      )}
    </Modal>
  );
}
