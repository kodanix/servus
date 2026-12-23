import { t } from "../../../shared/i18n";
import {
  ContextSettings,
  contextDefaults,
  type ContextValues,
} from "../../../shared/model/ContextSettings";
import { useEffect, useState } from "react";
import { Bot, Plus, Save, Trash2 } from "lucide-react";
import { api, errorMessage } from "../../../shared/api/client";
import { Modal } from "../../../shared/ui/Modal";
import { Select } from "../../../shared/ui/Select";
import type { Catalog } from "../../extensions/types";
import type { Workspace } from "../../projects/workspace/types";
import "./agents.css";

type Agent = ContextValues & {
  id?: string;
  name: string;
  description: string;
  instructions: string;
  model_id: string | null;
  enabled: boolean;
  tools: string[];
  skill_ids: string[];
  mcp_tools: string[];
  workspace_id: string | null;
  max_steps: number;
  max_seconds: number;
};
type Model = { id: string; name: string; execution?: string };
const blank = (): Agent => ({
  ...contextDefaults(),
  name: t("New agent"),
  description: "",
  instructions: "Complete the requested task and explain the result.",
  model_id: null,
  enabled: false,
  tools: [],
  skill_ids: [],
  mcp_tools: [],
  workspace_id: null,
  max_steps: 32,
  max_seconds: 300,
});
const labels: Record<string, string> = {
  web_search: t("Search the public web"),
  web_read: t("Read webpages"),
  download_file: t("Download into this project"),
  browser_open: t("Open a private browser page"),
  browser_read: t("Read browser text and controls"),
  browser_action: t("Click, type and navigate websites"),
  browser_screenshot: t("Capture screenshots and read their text"),
  browser_close: t("Close the private browser"),
  workspace_info: t("Read app overview"),
  list_models: t("List models"),
  workspace_files: t("List workspace files"),
  workspace_read_file: t("Read workspace files"),
  workspace_write_file: t("Write workspace files"),
  workspace_configure: t("Configure environment"),
  workspace_prepare: t("Prepare environment"),
  workspace_run: t("Run workspace code"),
  workspace_stop: t("Stop workspace code"),
  list_extension_tools: t("List allowed MCP tools"),
  call_extension_tool: t("Call allowed MCP tools"),
};
const toggle = (values: string[], value: string) =>
  values.includes(value)
    ? values.filter((v) => v !== value)
    : [...values, value];

export function AgentsPanel({ onClose }: { onClose: () => void }) {
  const [agents, setAgents] = useState<Agent[]>([]),
    [tools, setTools] = useState<string[]>([]);
  const [models, setModels] = useState<Model[]>([]),
    [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [extensions, setExtensions] = useState<Catalog | null>(null);
  const [draft, setDraft] = useState<Agent | null>(null),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState(false),
    [confirmation, setConfirmation] = useState("");
  async function refresh() {
    const [a, local, remote, w, e] = await Promise.all([
      api<{ agents: Agent[]; tools: string[] }>("/agents"),
      api<Model[]>("/text/models"),
      api<Model[]>("/providers/models"),
      api<Workspace[]>("/sandboxes"),
      api<Catalog>("/extensions"),
    ]);
    setAgents(a.agents);
    setTools(a.tools);
    setModels([...local, ...remote]);
    setWorkspaces(w);
    setExtensions(e);
  }
  useEffect(() => {
    void refresh().catch((e) => setError(errorMessage(e)));
  }, []);
  function change(update: Partial<Agent>) {
    setDraft((d) => (d ? { ...d, ...update } : d));
    setNotice("");
  }
  async function save() {
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      const body = Object.fromEntries(
        Object.keys(blank()).map((k) => [k, draft[k as keyof Agent]]),
      );
      const saved = await api<Agent>(
        "/agents" + (draft.id ? "/" + draft.id : ""),
        body,
        draft.id ? "PUT" : "POST",
      );
      setDraft(saved);
      await refresh();
      setNotice(
        t("Agent saved. Add an Agent step in an automation to use it."),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={t("Automation agents")}
      onClose={() => !busy && onClose()}
      wide
    >
      <p className="field-hint">
        {t(
          "Give a model a task, choose its tools, then use it in an Agent step. Each run has a step and time limit. Agents start off until you enable them.",
        )}
      </p>
      <div className="agents-layout">
        <aside className="agents-list" aria-label={t("Saved agents")}>
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => {
              setDraft(blank());
              setDeleting(false);
              setNotice("");
            }}
          >
            <Plus size={15} />
            {t("New agent")}
          </button>
          {agents.map((a) => (
            <button
              key={a.id}
              disabled={busy}
              className={`agent-item ${draft?.id === a.id ? "selected" : ""}`}
              onClick={() => {
                setDraft({ ...contextDefaults(), ...a });
                setDeleting(false);
                setConfirmation("");
              }}
            >
              <Bot size={17} />
              <span>
                {a.name}
                <small>{a.enabled ? t("Enabled") : t("Off")}</small>
              </span>
            </button>
          ))}
          {!agents.length && (
            <p className="field-hint">{t("No saved agents yet.")}</p>
          )}
        </aside>
        {!draft ? (
          <div className="agent-empty">
            <Bot size={32} />
            <h3>{t("A reusable assistant for an automation")}</h3>
            <p>
              {t(
                "Create one for writing, reviewing, or working with code in a project workspace.",
              )}
            </p>
          </div>
        ) : (
          <form
            className="agent-editor"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label>
              {t("Name")}
              <input
                required
                maxLength={80}
                value={draft.name}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            <label>
              {t("Model")}
              <Select
                aria-label={t("Agent model")}
                value={draft.model_id || ""}
                onValueChange={(model_id) =>
                  change({
                    model_id: model_id || null,
                    skill_ids: [],
                    mcp_tools: [],
                  })
                }
              >
                <option value="">{t("Choose a model")}</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.execution === "provider" ? t(" · API") : t(" · Local")}
                  </option>
                ))}
              </Select>
            </label>
            <ContextSettings
              modelId={draft.model_id || ""}
              value={draft}
              onChange={change}
            />
            <label>
              {t("Instructions")}
              <textarea
                aria-label={t("Agent instructions")}
                required
                rows={5}
                maxLength={16000}
                value={draft.instructions}
                onChange={(e) => change({ instructions: e.target.value })}
              />
            </label>
            <label>
              {t("Workspace")}
              <Select
                aria-label={t("Agent workspace")}
                value={draft.workspace_id || ""}
                onValueChange={(workspace_id) =>
                  change({ workspace_id: workspace_id || null })
                }
              >
                <option value="">{t("No workspace access")}</option>
                {workspaces
                  .filter((w) => w.assistant_enabled)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
              </Select>
              <small>
                {t(
                  "Set up a workspace in a project under Create and allow Servus to use it there first.",
                )}
              </small>
            </label>
            <fieldset>
              <legend>{t("Allowed actions")}</legend>
              <div className="agent-checks">
                {tools.map((tool) => (
                  <label className="check-label" key={tool}>
                    <input
                      type="checkbox"
                      checked={draft.tools.includes(tool)}
                      onChange={() =>
                        change({ tools: toggle(draft.tools, tool) })
                      }
                    />
                    {labels[tool] || tool}
                  </label>
                ))}
              </div>
            </fieldset>
            <details>
              <summary>{t("Skills, MCP permissions and limits")}</summary>
              <div className="agent-advanced">
                <label>
                  {t("Description")}
                  <input
                    maxLength={500}
                    value={draft.description}
                    onChange={(e) => change({ description: e.target.value })}
                  />
                </label>
                <fieldset>
                  <legend>{t("Skills")}</legend>
                  {extensions?.skills
                    .filter(
                      (s) =>
                        s.enabled && s.model_ids.includes(draft.model_id || ""),
                    )
                    .map((s) => (
                      <label key={s.id} className="check-label">
                        <input
                          type="checkbox"
                          checked={draft.skill_ids.includes(s.id!)}
                          onChange={() =>
                            change({
                              skill_ids: toggle(draft.skill_ids, s.id!),
                            })
                          }
                        />
                        {s.name}
                      </label>
                    ))}
                  <small>
                    {t(
                      "Only enabled skills assigned to the chosen model appear here. Manage them under Add-ons.",
                    )}
                  </small>
                </fieldset>
                <fieldset>
                  <legend>{t("MCP tools")}</legend>
                  {extensions?.connections
                    .filter(
                      (c) =>
                        c.enabled &&
                        c.model_ids.includes(draft.model_id || "") &&
                        (c.transport !== "sandbox" ||
                          c.workspace_id === draft.workspace_id),
                    )
                    .flatMap((c) =>
                      c.allowed_tools.map((t) => (
                        <label key={c.id + t} className="check-label">
                          <input
                            type="checkbox"
                            checked={draft.mcp_tools.includes(c.id + ":" + t)}
                            onChange={() =>
                              change({
                                mcp_tools: toggle(
                                  draft.mcp_tools,
                                  c.id + ":" + t,
                                ),
                              })
                            }
                          />
                          {c.name} / {t}
                        </label>
                      )),
                    )}
                  <small>
                    {t(
                      "Also allow “Call allowed MCP tools” above to use these tools.",
                    )}
                  </small>
                </fieldset>
                <div className="agent-limits">
                  <label>
                    {t("Maximum steps")}
                    <input
                      type="number"
                      min={1}
                      max={128}
                      required
                      value={draft.max_steps}
                      onChange={(e) =>
                        change({ max_steps: Number(e.target.value) })
                      }
                    />
                  </label>
                  <label>
                    {t("Time limit (seconds)")}
                    <input
                      type="number"
                      min={15}
                      max={900}
                      required
                      value={draft.max_seconds}
                      onChange={(e) =>
                        change({ max_seconds: Number(e.target.value) })
                      }
                    />
                  </label>
                </div>
              </div>
            </details>
            <label className="check-label">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => change({ enabled: e.target.checked })}
              />
              {t("Enable this agent for automation runs")}
            </label>
            <div className="agent-actions">
              <button className="button primary" disabled={busy}>
                <Save size={15} />
                {t("Save agent")}
              </button>
              {draft.id && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() => setDeleting(!deleting)}
                >
                  <Trash2 size={15} />
                  {t("Delete")}
                </button>
              )}
            </div>
            {deleting && (
              <div className="agent-delete">
                <p>
                  {t(
                    "Delete this definition permanently. Existing run results remain. Type ",
                  )}
                  <strong>{draft.name}</strong>
                  {t(" to confirm.")}
                </p>
                <input
                  aria-label={t("Confirm agent name")}
                  value={confirmation}
                  onChange={(e) => setConfirmation(e.target.value)}
                />
                <button
                  type="button"
                  className="button danger"
                  disabled={busy || confirmation !== draft.name}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await api(
                        "/agents/" + draft.id,
                        { confirmation },
                        "DELETE",
                      );
                      setDraft(null);
                      setDeleting(false);
                      await refresh();
                    } catch (e) {
                      setError(errorMessage(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {t("Delete permanently")}
                </button>
              </div>
            )}
          </form>
        )}
      </div>
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="field-hint" role="status">
          {notice}
        </p>
      )}
    </Modal>
  );
}
