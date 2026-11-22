import { useEffect, useRef, useState } from "react";
import { FileCode, FolderOpen, GitBranch, Search } from "lucide-react";
import { api, apiBlob, errorMessage } from "../../shared/api/client";
import { downloadBlob } from "../../shared/lib/download";
import { t } from "../../shared/i18n";
import { Select } from "../../shared/ui/Select";
import "./repositories.css";

type Repository = {
  id: string;
  name: string;
  source_path: string;
  source_enabled: boolean;
  workspace_id: string;
  file_count: number;
  skipped_files: number;
};
type Detail = Repository & {
  workspace: { files: { path: string; bytes: number; sha256: string }[] };
};
type Patch = { id: string; title: string; status: string; diff: string };

export function RepositoryPanel({
  projectId,
  onWorkspace,
}: {
  projectId: string;
  onWorkspace: (id: string) => void;
}) {
  const [records, setRecords] = useState<Repository[]>([]);
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [path, setPath] = useState("");
  const [name, setName] = useState(t("Code project"));
  const [template, setTemplate] = useState("python");
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<
    { path: string; line: number; text: string }[]
  >([]);
  const [file, setFile] = useState<{
    path: string;
    content: string;
    sha256: string;
  } | null>(null);
  const [draft, setDraft] = useState("");
  const [patches, setPatches] = useState<Patch[]>([]);
  const [git, setGit] = useState("");
  const [reconnectPath, setReconnectPath] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const epoch = useRef(0);
  async function listing() {
    const values = await api<Repository[]>(
      `/repositories?project_id=${projectId}`,
    );
    setRecords(values);
    setSelected((old) => old || values[0]?.id || "");
  }
  async function details(identity: string) {
    const current = ++epoch.current;
    const [value, edits] = await Promise.all([
      api<Detail>(`/repositories/${identity}`),
      api<Patch[]>(`/repositories/${identity}/patches`),
    ]);
    if (current === epoch.current) {
      setDetail(value);
      setReconnectPath(value.source_path || "");
      setPatches(edits);
    }
  }
  useEffect(() => {
    void listing().catch((e) => setError(errorMessage(e)));
    return () => {
      epoch.current++;
    };
  }, [projectId]);
  useEffect(() => {
    setFile(null);
    setDraft("");
    setGit("");
    setMatches([]);
    if (selected)
      void details(selected).catch((e) => setError(errorMessage(e)));
  }, [selected]);
  async function action(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function openFile(filename: string) {
    if (!detail) return;
    const current = ++epoch.current;
    const value = await api<{ path: string; content: string; sha256: string }>(
      `/sandboxes/${detail.workspace_id}/file?path=${encodeURIComponent(filename)}`,
    );
    if (current === epoch.current) {
      setFile(value);
      setDraft(value.content);
    }
  }
  return (
    <section className="repository-panel">
      <header>
        <div>
          <p className="eyebrow">{t("CODE PROJECT")}</p>
          <h2>{t("Read, improve, then review")}</h2>
          <p>
            {t(
              "Import a source folder into a project copy. Review edits here; run code only in its isolated workspace.",
            )}
          </p>
        </div>
        <FolderOpen size={28} />
      </header>
      <details className="ops-card" open={!records.length}>
        <summary>{t("Import a repository folder")}</summary>
        <form
          className="ops-form"
          onSubmit={(e) => {
            e.preventDefault();
            void action(async () => {
              const value = await api<Repository>("/repositories", {
                project_id: projectId,
                path,
                name,
                template,
              });
              await listing();
              setSelected(value.id);
              setPath("");
            });
          }}
        >
          <label>
            {t("Name")}
            <input
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </label>
          <label>
            {t("Source folder")}
            <input
              value={path}
              placeholder="C:\\Projects\\my-app"
              onChange={(e) => setPath(e.target.value)}
              required
            />
          </label>
          {window.servusDesktop?.chooseFolder && (
            <button
              type="button"
              className="button secondary"
              onClick={() =>
                void action(async () => {
                  const value = await window.servusDesktop!.chooseFolder!();
                  if (value) setPath(value);
                })
              }
            >
              {t("Choose folder")}
            </button>
          )}
          <label>
            {t("Environment")}
            <Select value={template} onValueChange={setTemplate}>
              <option value="python">Python</option>
              <option value="node">Node.js</option>
            </Select>
          </label>
          <button className="button primary" disabled={busy || !path.trim()}>
            {t("Import project copy")}
          </button>
        </form>
        <p className="field-hint">
          {t(
            "Up to 500 UTF-8 source files / 32 MiB. Dependencies, links, common credential files and build folders are excluded. Review files before sending them to an API model.",
          )}
        </p>
      </details>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!!records.length && (
        <div className="repository-toolbar">
          <Select
            value={selected}
            onValueChange={setSelected}
            aria-label={t("Code project")}
          >
            {records.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
          <button
            className="button secondary"
            disabled={!detail || busy}
            onClick={() => detail && onWorkspace(detail.workspace_id)}
          >
            {t("Open isolated workspace")}
          </button>
          <button
            className="button secondary"
            disabled={!detail?.source_enabled || busy}
            onClick={() =>
              void action(async () =>
                setGit(
                  (await api<{ text: string }>(`/repositories/${selected}/git`))
                    .text || t("Working tree clean"),
                ),
              )
            }
          >
            <GitBranch size={15} />
            {t("Git status")}
          </button>
          <button
            className="button secondary"
            disabled={!detail?.source_enabled || busy}
            onClick={() =>
              void action(async () =>
                setGit(
                  (
                    await api<{ text: string }>(
                      `/repositories/${selected}/git?mode=diff`,
                    )
                  ).text || t("No unstaged changes"),
                ),
              )
            }
          >
            {t("Source diff")}
          </button>
        </div>
      )}
      {detail && (
        <>
          <p className="field-hint">
            {t("Original source")}: {detail.source_path} · {detail.file_count}{" "}
            {t("files")} · {detail.skipped_files} {t("excluded")}
          </p>
          <details className="ops-card">
            <summary>
              {t("Original folder access")} ·{" "}
              {detail.source_enabled ? t("Connected") : t("Disconnected")}
            </summary>
            <p className="field-hint">
              {t(
                "The project copy stays available. This connection only permits reading Git status and differences from the original folder.",
              )}
            </p>
            <form
              className="ops-form"
              onSubmit={(event) => {
                event.preventDefault();
                void action(async () => {
                  await api(
                    `/repositories/${selected}/source`,
                    {
                      enabled: !detail.source_enabled,
                      ...(!detail.source_enabled
                        ? { path: reconnectPath }
                        : {}),
                    },
                    "PATCH",
                  );
                  setGit("");
                  await details(selected);
                  await listing();
                });
              }}
            >
              {!detail.source_enabled && (
                <label>
                  {t("Original folder")}
                  <input
                    required
                    value={reconnectPath}
                    onChange={(event) => setReconnectPath(event.target.value)}
                  />
                </label>
              )}
              <button
                className="button secondary"
                disabled={
                  busy || (!detail.source_enabled && !reconnectPath.trim())
                }
              >
                {detail.source_enabled
                  ? t("Disconnect source")
                  : t("Reconnect source")}
              </button>
            </form>
          </details>
          {git && (
            <pre className="repository-diff" tabIndex={0}>
              {git}
            </pre>
          )}
          <form
            className="repository-toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              void action(async () =>
                setMatches(
                  await api(
                    `/repositories/${selected}/search?q=${encodeURIComponent(query)}`,
                  ),
                ),
              );
            }}
          >
            <Search size={16} />
            <input
              aria-label={t("Search source files")}
              placeholder={t("Search source files")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              className="button secondary"
              disabled={!query.trim() || busy}
            >
              {t("Search")}
            </button>
          </form>
          {!!matches.length && (
            <div className="repository-matches">
              {matches.map((r, i) => (
                <button
                  key={i}
                  onClick={() => void action(() => openFile(r.path))}
                >
                  <strong>
                    {r.path}:{r.line}
                  </strong>
                  <span>{r.text}</span>
                </button>
              ))}
            </div>
          )}
          <div className="repository-editor">
            <nav aria-label={t("Source files")}>
              {detail.workspace.files.map((item) => (
                <button
                  key={item.path}
                  className={file?.path === item.path ? "selected" : ""}
                  disabled={busy}
                  onClick={() => void action(() => openFile(item.path))}
                >
                  <FileCode size={14} />
                  {item.path}
                </button>
              ))}
            </nav>
            <div>
              {file ? (
                <>
                  <div className="repository-toolbar">
                    <strong>{file.path}</strong>
                    <button
                      className="button primary"
                      disabled={busy || draft === file.content}
                      onClick={() =>
                        void action(async () => {
                          await api(`/repositories/${selected}/patches`, {
                            title: t("Edit {value0}", { value0: file.path }),
                            files: [
                              {
                                path: file.path,
                                content: draft,
                                expected_sha256: file.sha256,
                              },
                            ],
                          });
                          await details(selected);
                        })
                      }
                    >
                      {t("Preview edit")}
                    </button>
                  </div>
                  <textarea
                    className="code-editor"
                    spellCheck={false}
                    aria-label={t("Source editor")}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                </>
              ) : (
                <p>{t("Choose a file to read or propose an edit.")}</p>
              )}
            </div>
          </div>
          {!!patches.length && (
            <section className="repository-patches">
              <h3>{t("Review edits")}</h3>
              {patches.map((patch) => (
                <details
                  className="ops-card"
                  key={patch.id}
                  open={
                    patch.status === "proposed" || patch.status === "applied"
                  }
                >
                  <summary>
                    {patch.title} · {t(patch.status)}
                  </summary>
                  <pre className="repository-diff" tabIndex={0}>
                    {patch.diff || t("No text changes")}
                  </pre>
                  <div className="repository-toolbar">
                    {patch.status === "proposed" && (
                      <button
                        className="button primary"
                        disabled={busy}
                        onClick={() =>
                          void action(async () => {
                            await api(
                              `/repositories/patches/${patch.id}/apply`,
                              {},
                            );
                            await details(selected);
                            if (file) await openFile(file.path);
                          })
                        }
                      >
                        {t("Apply to project copy")}
                      </button>
                    )}
                    {patch.status === "applied" && (
                      <button
                        className="button secondary"
                        disabled={busy}
                        onClick={() =>
                          void action(async () => {
                            await api(
                              `/repositories/patches/${patch.id}/undo`,
                              {},
                            );
                            await details(selected);
                            if (file) await openFile(file.path);
                          })
                        }
                      >
                        {t("Undo edit")}
                      </button>
                    )}
                    <button
                      className="button secondary"
                      onClick={() =>
                        void action(async () =>
                          downloadBlob(
                            await apiBlob(
                              `/repositories/patches/${patch.id}/export`,
                            ),
                            "servus-edit.patch",
                          ),
                        )
                      }
                    >
                      {t("Export patch")}
                    </button>
                  </div>
                </details>
              ))}
            </section>
          )}
        </>
      )}
    </section>
  );
}
