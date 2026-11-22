import { getLocale, t } from "../../../shared/i18n";
import { statusLabel } from "../../../shared/lib/status";

import {
  Download,
  FileCode,
  FolderCode,
  Play,
  Plus,
  RefreshCw,
  Save,
  Square,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, apiBlob, errorMessage } from "../../../shared/api/client";
import { downloadBlob } from "../../../shared/lib/download";
import { Modal } from "../../../shared/ui/Modal";
import { Select } from "../../../shared/ui/Select";
import { EnvironmentFields } from "./EnvironmentFields";
import { DEFAULT_RECIPE, isWorking } from "./types";
import type { Capabilities, Recipe, Workspace, WorkspaceRun } from "./types";
import "./workspace.css";

export function ProjectWorkspace({
  projectId,
  initialWorkspaceId = "",
}: {
  projectId: string;
  initialWorkspaceId?: string;
}) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [selected, setSelected] = useState("");
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [runs, setRuns] = useState<WorkspaceRun[]>([]);
  const [tab, setTab] = useState<"files" | "runs" | "environment">("files");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState(t("Code workspace"));
  const [recipe, setRecipe] = useState<Recipe>(DEFAULT_RECIPE);
  const [environment, setEnvironment] = useState<Recipe>(DEFAULT_RECIPE);
  const [filename, setFilename] = useState("main.py");
  const [content, setContent] = useState("");
  const [savedHash, setSavedHash] = useState<string | undefined>();
  const [savedFile, setSavedFile] = useState({ path: "", content: "" });
  const [command, setCommand] = useState("python3 main.py");
  const [deleting, setDeleting] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const epoch = useRef(0);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const fileRequest = useRef(0);
  const workspace = workspaces.find((item) => item.id === selected);
  const working = isWorking(workspace);
  const dirty = filename !== savedFile.path || content !== savedFile.content;

  async function refresh(id = selected, currentEpoch = epoch.current) {
    const values = await api<Workspace[]>(
      `/sandboxes?project_id=${encodeURIComponent(projectId)}`,
    );
    if (currentEpoch !== epoch.current) return;
    setWorkspaces(values);
    const next = values.some((item) => item.id === id)
      ? id
      : values[0]?.id || "";
    setSelected(next);
    if (next) {
      const history = await api<WorkspaceRun[]>(`/sandboxes/${next}/runs`);
      if (currentEpoch === epoch.current) setRuns(history);
    } else setRuns([]);
  }

  useEffect(() => {
    const currentEpoch = ++epoch.current;
    setWorkspaces([]);
    setSelected("");
    setRuns([]);
    setError("");
    setNotice("");
    setContent("");
    setSavedHash(undefined);
    setSavedFile({ path: "", content: "" });
    void refresh(initialWorkspaceId, currentEpoch).catch((e) => {
      if (currentEpoch === epoch.current) setError(errorMessage(e));
    });
    void api<Capabilities>("/sandboxes/capabilities")
      .then((value) => {
        if (currentEpoch === epoch.current) setCapabilities(value);
      })
      .catch((e) => {
        if (currentEpoch === epoch.current) setError(errorMessage(e));
      });
    return () => {
      epoch.current++;
    };
  }, [projectId, initialWorkspaceId]);

  useEffect(() => {
    if (!workspace) return;
    setEnvironment(workspace.recipe);
    setFilename(workspace.recipe.template === "python" ? "main.py" : "main.js");
    setCommand(
      workspace.recipe.template === "python"
        ? "python3 main.py"
        : "node main.js",
    );
    setContent("");
    setSavedHash(undefined);
    setSavedFile({ path: "", content: "" });
    void refresh(workspace.id).catch((e) => setError(errorMessage(e)));
    if (workspace.files[0])
      void openFile(workspace.files[0].path, workspace.id);
  }, [workspace?.id]);

  useEffect(() => {
    if (!working) return;
    const timer = window.setInterval(() => {
      void refresh().catch((e) => setError(errorMessage(e)));
    }, 1500);
    return () => window.clearInterval(timer);
  }, [working, selected, projectId]);

  async function action(fn: () => Promise<unknown>, message?: string) {
    const currentEpoch = epoch.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await fn();
      if (currentEpoch !== epoch.current) return;
      await refresh(
        result && typeof result === "object" && "workspace_id" in result
          ? String(result.workspace_id)
          : selectedRef.current,
      );
      if (message) setNotice(message);
    } catch (e) {
      if (currentEpoch === epoch.current) setError(errorMessage(e));
    } finally {
      if (currentEpoch === epoch.current) setBusy(false);
    }
  }

  async function create() {
    const item = await api<Workspace>("/sandboxes", {
      project_id: projectId,
      name,
      recipe,
    });
    const path = recipe.template === "python" ? "main.py" : "main.js";
    const text =
      recipe.template === "python"
        ? 'from pathlib import Path\n\nPath("result.txt").write_text("Hello from your workspace!")\nprint("Saved result.txt")\n'
        : 'const fs = require("fs");\nfs.writeFileSync("result.txt", "Hello from your workspace!");\nconsole.log("Saved result.txt");\n';
    await api(`/sandboxes/${item.id}/file`, { path, content: text }, "PUT");
    setCreating(false);
    setSelected(item.id);
    await refresh(item.id);
    return { workspace_id: item.id };
  }

  async function openFile(path: string, target = selected) {
    const currentEpoch = epoch.current,
      request = ++fileRequest.current;
    setError("");
    try {
      const value = await api<{
        path: string;
        content: string;
        sha256: string;
      }>(`/sandboxes/${target}/file?path=${encodeURIComponent(path)}`);
      if (
        currentEpoch !== epoch.current ||
        selectedRef.current !== target ||
        request !== fileRequest.current
      )
        return;
      setFilename(value.path);
      setContent(value.content);
      setSavedHash(value.sha256);
      setSavedFile({ path: value.path, content: value.content });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function download() {
    const blob = await apiBlob(`/sandboxes/${selected}/export`);
    downloadBlob(blob, `${workspace?.name || "workspace"}.zip`);
  }

  return (
    <section className="project-workspace" aria-label={t("Project workspace")}>
      <header className="workspace-heading">
        <div>
          <p className="eyebrow">{t("A PLACE FOR YOUR AI TO WORK")}</p>
          <h2>
            {t("Project workspace ")}
            <span className="beta-badge">{t("Beta")}</span>
          </h2>
          <p className="muted">
            {t(
              "Write code, run it in an isolated container, and keep the results here.",
            )}
          </p>
        </div>
        <button
          className="button primary"
          onClick={() => {
            setCreating(true);
            setRecipe(DEFAULT_RECIPE);
          }}
        >
          <Plus size={16} />
          {t("New workspace")}
        </button>
      </header>
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="workspace-notice" role="status">
          {notice}
        </p>
      )}
      {!workspaces.length ? (
        <div className="workspace-empty">
          <FolderCode size={36} />
          <h3>{t("Your project, with room to experiment")}</h3>
          <p>
            {t(
              "Create a Python or Node.js workspace. Add files, prepare the environment once, then run commands without touching your computer’s files.",
            )}
          </p>
          <ol>
            <li>{t("Create a workspace")}</li>
            <li>{t("Prepare its environment")}</li>
            <li>{t("Run code or select it in Chat")}</li>
          </ol>
          <button className="button primary" onClick={() => setCreating(true)}>
            <Plus size={16} />
            {t("Create your first workspace")}
          </button>
        </div>
      ) : (
        <>
          <div className="workspace-topbar">
            <Select
              aria-label={t("Choose project workspace")}
              value={selected}
              disabled={busy}
              onValueChange={setSelected}
            >
              {workspaces.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
            <span className={`workspace-status ${working ? "active" : ""}`}>
              {workspace ? statusLabel(workspace.status) : ""}
            </span>
            <span className="muted">{t(workspace?.message || "")}</span>
          </div>
          {workspace && (
            <>
              <div className="workspace-summary">
                <span>
                  {workspace.recipe.template === "python"
                    ? t("Python")
                    : t("Node.js")}
                </span>
                <span>
                  {workspace.recipe.cpus}
                  {t(" CPU · ")}
                  {workspace.recipe.memory_mb}
                  {t(" MiB RAM")}
                </span>
                <span>{t("Network off")}</span>
                <span>
                  {t("Saved files:")}{" "}
                  {(
                    workspace.files.reduce((sum, item) => sum + item.bytes, 0) /
                    1024
                  ).toFixed(1)}{" "}
                  {t("KiB")}
                </span>
              </div>
              <div className="workspace-actions">
                <button
                  className="button primary"
                  disabled={busy || working}
                  onClick={() =>
                    action(() => api(`/sandboxes/${selected}/prepare`, {}))
                  }
                >
                  <RefreshCw size={15} />
                  {workspace.image_digest
                    ? t("Prepare again")
                    : t("Prepare environment")}
                </button>
                <button
                  className="button secondary"
                  disabled={busy || !working}
                  onClick={() =>
                    action(() => api(`/sandboxes/${selected}/stop`, {}))
                  }
                >
                  <Square size={15} />
                  {t("Stop")}
                </button>
                <button
                  className="button ghost"
                  disabled={busy || !workspace.files.length}
                  onClick={() => action(download)}
                >
                  <Download size={15} />
                  {t("Export files")}
                </button>
                {workspace.status === "outcome_unknown" && (
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() =>
                      action(() => api("/sandboxes/reconcile", {}))
                    }
                  >
                    {t("Reconnect engine")}
                  </button>
                )}
                <label className="workspace-assistant">
                  <input
                    type="checkbox"
                    checked={workspace.assistant_enabled}
                    disabled={busy || (working && !workspace.assistant_enabled)}
                    onChange={(e) =>
                      action(() =>
                        api(
                          `/sandboxes/${selected}`,
                          { assistant_enabled: e.target.checked },
                          "PATCH",
                        ),
                      )
                    }
                  />
                  {t("Allow the assistant to use this workspace")}
                </label>
              </div>
              <nav className="view-tabs" aria-label={t("Workspace sections")}>
                {(
                  [
                    ["files", t("Files & run")],
                    ["runs", t("Run history")],
                    ["environment", t("Environment")],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    aria-pressed={tab === key}
                    onClick={() => setTab(key)}
                  >
                    {label}
                  </button>
                ))}
              </nav>
              {tab === "files" && (
                <div className="workspace-file-layout">
                  <aside className="workspace-file-list">
                    <h3>{t("Saved files")}</h3>
                    {workspace.files.map((file) => (
                      <button
                        className={filename === file.path ? "selected" : ""}
                        key={file.path}
                        onClick={() => openFile(file.path)}
                      >
                        <FileCode size={15} />
                        <span>{file.path}</span>
                      </button>
                    ))}
                    <button
                      onClick={() => {
                        setFilename("");
                        setContent("");
                        setSavedHash(undefined);
                        setSavedFile({ path: "", content: "" });
                      }}
                    >
                      <Plus size={15} />
                      {t("New file")}
                    </button>
                  </aside>
                  <div className="workspace-editor">
                    <label>
                      {t("Filename")}
                      <input
                        aria-label={t("Workspace filename")}
                        disabled={working || busy}
                        value={filename}
                        placeholder={t("main.py")}
                        onChange={(e) => {
                          setFilename(e.target.value);
                          setSavedHash(undefined);
                        }}
                      />
                    </label>
                    <label>
                      {t("File contents")}
                      <textarea
                        aria-label={t("Workspace file contents")}
                        spellCheck={false}
                        disabled={working || busy}
                        value={content}
                        placeholder={t(
                          "Open a saved file, or write a new one here.",
                        )}
                        onChange={(e) => setContent(e.target.value)}
                      />
                    </label>
                    <button
                      className="button secondary"
                      disabled={working || busy || !filename.trim()}
                      onClick={() =>
                        action(async () => {
                          await api(
                            `/sandboxes/${selected}/file`,
                            {
                              path: filename,
                              content,
                              expected_sha256: savedHash,
                            },
                            "PUT",
                          );
                          await openFile(filename);
                        }, t("File saved."))
                      }
                    >
                      <Save size={15} />
                      {t("Save file")}
                    </button>
                    <form
                      className="workspace-command"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void action(async () => {
                          if (dirty) {
                            await api(
                              `/sandboxes/${selected}/file`,
                              {
                                path: filename,
                                content,
                                expected_sha256: savedHash,
                              },
                              "PUT",
                            );
                            await openFile(filename);
                          }
                          return api(`/sandboxes/${selected}/run`, {
                            argv: ["/bin/sh", "-c", command],
                          });
                        });
                      }}
                    >
                      <label>
                        {t("Command")}
                        <input
                          aria-label={t("Workspace command")}
                          disabled={busy || working}
                          value={command}
                          onChange={(e) => setCommand(e.target.value)}
                        />
                      </label>
                      <button
                        className="button primary"
                        type="submit"
                        disabled={
                          busy ||
                          working ||
                          (dirty && !filename.trim()) ||
                          !workspace.image_digest ||
                          !command.trim()
                        }
                      >
                        <Play size={15} />
                        {dirty ? t("Save & run") : t("Run command")}
                      </button>
                    </form>
                    <p className="muted">
                      {t(
                        "Your current file is saved before running. Completed changes are kept as a new snapshot.",
                      )}
                    </p>
                    {runs[0] && (
                      <div className="workspace-output">
                        <h3>
                          {t("Latest result")}{" "}
                          <span>
                            {runs[0].exit_code === undefined
                              ? runs[0].status
                              : t("Exit {value0}", {
                                  value0: runs[0].exit_code,
                                })}
                          </span>
                        </h3>
                        <pre>
                          {runs[0].stdout ||
                            runs[0].error ||
                            t("Waiting for the command to finish…")}
                        </pre>
                      </div>
                    )}
                  </div>
                </div>
              )}
              {tab === "runs" && (
                <div className="workspace-history">
                  {!runs.length && (
                    <p className="muted">
                      {t("Your commands and results will appear here.")}
                    </p>
                  )}
                  {runs.map((run) => (
                    <details key={run.id}>
                      <summary>
                        <code>{run.argv.join(" ")}</code>
                        <span>
                          {statusLabel(run.status)}
                          {run.exit_code !== undefined
                            ? t(" · exit {value0}", { value0: run.exit_code })
                            : ""}
                        </span>
                      </summary>
                      <p className="muted">
                        {new Date(run.created_at).toLocaleString(getLocale())}
                        {run.timed_out ? t(" · time limit reached") : ""}
                        {run.output_limited ? t(" · output limit reached") : ""}
                      </p>
                      <pre>{run.stdout || run.error || t("No output")}</pre>
                    </details>
                  ))}
                </div>
              )}
              {tab === "environment" && (
                <div className="workspace-environment">
                  <EnvironmentFields
                    value={environment}
                    onChange={setEnvironment}
                    disabled={busy || working}
                  />
                  <button
                    className="button secondary"
                    disabled={busy || working}
                    onClick={() =>
                      action(
                        () =>
                          api(
                            `/sandboxes/${selected}`,
                            { recipe: environment },
                            "PATCH",
                          ),
                        t(
                          "Environment settings saved. Prepare again to apply them.",
                        ),
                      )
                    }
                  >
                    <Save size={15} />
                    {t("Save environment")}
                  </button>
                  <div className="workspace-engine-list">
                    {capabilities?.engines.map((engine) => (
                      <p key={engine.kind}>
                        <strong>
                          {engine.kind === "podman" ? t("Podman") : t("Docker")}
                        </strong>{" "}
                        ·{" "}
                        {engine.available
                          ? t("Ready ({value0})", { value0: engine.version })
                          : engine.message}
                      </p>
                    ))}
                    <button
                      className="button ghost"
                      disabled={busy}
                      onClick={() =>
                        action(async () =>
                          setCapabilities(
                            await api<Capabilities>("/sandboxes/capabilities"),
                          ),
                        )
                      }
                    >
                      <RefreshCw size={14} />
                      {t("Check engines")}
                    </button>
                  </div>
                  <p className="muted">{capabilities?.storage}</p>
                  <details>
                    <summary>{t("Environment details")}</summary>
                    <p>{capabilities?.limits}</p>
                    <p>{t("Saved workspace folder")}</p>
                    <code>{workspace.folder}</code>
                    <p>{t("Pinned environment image")}</p>
                    <code>
                      {workspace.image_digest ||
                        t("Assigned when you prepare the environment")}
                    </code>
                  </details>
                  <button
                    className="button danger"
                    disabled={busy || working}
                    onClick={() => {
                      setDeleting(true);
                      setConfirmation("");
                    }}
                  >
                    <Trash2 size={15} />
                    {t("Delete workspace")}
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
      {creating && (
        <Modal
          title={t("Create a workspace")}
          onClose={() => !busy && setCreating(false)}
          wide
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void action(create);
            }}
          >
            <p className="muted">
              {t(
                "A separate place for code and files. Your project and model library stay outside the container.",
              )}
            </p>
            <label>
              {t("Workspace name")}
              <input
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <EnvironmentFields
              value={recipe}
              onChange={setRecipe}
              disabled={busy}
            />
            <p className="muted">
              {t(
                "Preparing downloads the selected base image and any pinned dependencies. Running is offline and CPU-only.",
              )}
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="button ghost"
                onClick={() => setCreating(false)}
              >
                {t("Cancel")}
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={busy || !name.trim()}
              >
                {t("Create workspace")}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {deleting && workspace && (
        <Modal
          title={t("Delete workspace permanently")}
          onClose={() => !busy && setDeleting(false)}
        >
          <p>
            {t("This removes ")}
            <strong>{workspace.name}</strong>
            {t(
              ", its saved snapshots and run history. Your project’s other files and models stay available.",
            )}
          </p>
          <label>
            {t("Type ")}
            {workspace.name}
            <input
              aria-label={t("Confirm workspace name")}
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </label>
          <div className="modal-actions">
            <button className="button ghost" onClick={() => setDeleting(false)}>
              {t("Cancel")}
            </button>
            <button
              className="button danger"
              disabled={busy || confirmation !== workspace.name}
              onClick={() =>
                action(async () => {
                  await api(`/sandboxes/${selected}/delete`, { confirmation });
                  setDeleting(false);
                }, t("Workspace deleted."))
              }
            >
              {t("Delete permanently")}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
