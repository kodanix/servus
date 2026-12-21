import {
  FolderInput,
  Link,
  Plus,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import { useState } from "react";
import {
  ContextSettings,
  contextDefaults,
  type ContextValues,
} from "../../shared/model/ContextSettings";
import { t } from "../../shared/i18n";
import { useAdvancedFeatures } from "../../shared/lib/advancedFeatures";
import { friendlyModelName } from "../../shared/lib/modelNames";
import { Select } from "../../shared/ui/Select";
import type { Project } from "../../shared/api/types";
import type {
  InputGrant,
  TaskDefinition,
  TaskDocument,
  TaskModel,
  TaskMcpTool,
  TaskNavigation,
  TaskTemplate,
} from "./types";

export function TaskForm({
  value,
  onChange,
  projects,
  models,
  documents,
  grants,
  workflows,
  connections,
  repositories,
  mcpTools,
  template,
  editing,
  busy,
  onFolder,
  onRevoke,
  onUpload,
  onNavigate,
}: {
  value: TaskDefinition;
  onChange: (next: TaskDefinition) => void;
  projects: Project[];
  models: TaskModel[];
  documents: TaskDocument[];
  grants: InputGrant[];
  workflows: { id: string; name: string }[];
  template?: TaskTemplate;
  connections: {
    id: string;
    name: string;
    enabled: boolean;
    has_secret?: boolean;
  }[];
  repositories: { id: string; name: string; source_enabled: boolean }[];
  mcpTools: TaskMcpTool[];
  editing: boolean;
  busy: boolean;
  onFolder: (path: string) => Promise<void>;
  onRevoke: (id: string) => void;
  onUpload: (file: File) => void;
  onNavigate?: TaskNavigation;
}) {
  const advanced = useAdvancedFeatures();
  const [folder, setFolder] = useState("");
  const [contextOpen, setContextOpen] = useState(false);
  const patch = (changes: Partial<TaskDefinition>) =>
    onChange({ ...value, ...changes });
  const schedule = (changes: Partial<TaskDefinition["schedule"]>) =>
    patch({ schedule: { ...value.schedule, ...changes } });
  const settings = (changes: Partial<TaskDefinition["settings"]>) =>
    patch({
      settings: { ...value.settings, ...changes } as TaskDefinition["settings"],
    });
  return (
    <div className="task-form">
      <div className="task-fields">
        <label>
          {t("Task name")}
          <input
            value={value.name}
            maxLength={100}
            onChange={(event) => patch({ name: event.target.value })}
            placeholder={t("Give this task a memorable name")}
          />
        </label>
        <label>
          {t("Save results in")}
          <Select
            value={value.project_id}
            disabled={editing || busy}
            onValueChange={(project_id) =>
              patch({ project_id, document_ids: [], input_sources: [] })
            }
          >
            <option value="">{t("Choose a project")}</option>
            {projects
              .filter((project) => !project.archived)
              .map((project) => (
                <option value={project.id} key={project.id}>
                  {project.name}
                </option>
              ))}
          </Select>
        </label>
      </div>
      {template?.requires_model && (
        <label>
          {t("Model")}
          <Select
            value={value.model_id || ""}
            onValueChange={(model_id) =>
              patch({ model_id: model_id || null, model_ref: null })
            }
          >
            <option value="">{t("Choose a text model")}</option>
            {models.map((model) => (
              <option key={model.id} value={model.id}>
                {advanced || model.execution === "provider"
                  ? model.name
                  : friendlyModelName(model.name)}
                {model.execution === "provider"
                  ? ` · ${t("API")}`
                  : ` · ${t("Local")}`}
              </option>
            ))}
          </Select>
          <span className="muted">
            {value.model_id?.startsWith("provider:")
              ? t(
                  "Selected inputs are sent to this API provider. Its usage charges apply.",
                )
              : t("Local models keep task inputs on this computer.")}
          </span>
        </label>
      )}
      {value.kind === "workflow" ? (
        <label>
          {t("Workflow")}
          <Select
            value={value.workflow_id || ""}
            onValueChange={(workflow_id) =>
              patch({ workflow_id: workflow_id || null })
            }
          >
            <option value="">{t("Choose a workflow")}</option>
            {workflows.map((workflow) => (
              <option value={workflow.id} key={workflow.id}>
                {workflow.name}
              </option>
            ))}
          </Select>
          <span className="muted">
            {t(
              "Choose the same project as the workflow. Its configured tools and permissions apply.",
            )}
          </span>
        </label>
      ) : (
        <>
          <label>
            {t(template?.input_label || "Input")}
            <textarea
              rows={value.kind === "table_review" ? 7 : 5}
              value={value.input_text}
              maxLength={40000}
              onChange={(event) => patch({ input_text: event.target.value })}
              placeholder={
                value.kind === "table_review"
                  ? t(
                      "Paste CSV with a header row, or select one CSV document below.",
                    )
                  : t("Add the request, notes or text to work with.")
              }
            />
          </label>
          <label>
            {t("Instructions")}
            <textarea
              rows={3}
              value={value.instructions}
              maxLength={8000}
              onChange={(event) => patch({ instructions: event.target.value })}
              placeholder={t(
                "Optional: audience, tone, language, format or details to check.",
              )}
            />
          </label>
        </>
      )}
      {value.kind !== "workflow" && (
        <details
          className="task-disclosure"
          open={
            !!value.document_ids.length ||
            !!value.input_sources.length ||
            !!template?.requires_documents
          }
        >
          <summary>
            <Link size={16} />
            {t("Inputs and access")}
            <span>
              {t("{count} selected", {
                count: value.document_ids.length + value.input_sources.length,
              })}
            </span>
          </summary>
          <div className="task-disclosure-body">
            <p className="muted">
              {t(
                "Only selected documents and authorized inputs are read. Results and their source references stay in this project.",
              )}
            </p>
            <div className="task-inline-heading">
              <strong>{t("Project documents")}</strong>
              <label className="button task-upload">
                <Upload size={14} />
                {t("Add document")}
                <input
                  type="file"
                  disabled={busy || !value.project_id}
                  accept=".pdf,.docx,.xlsx,.csv,.tsv,.txt,.md,.log,.json,.png,.jpg,.jpeg,.webp"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) onUpload(file);
                    event.target.value = "";
                  }}
                />
              </label>
              {onNavigate && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => onNavigate("documents", value.project_id)}
                >
                  {t("Manage documents")}
                </button>
              )}
            </div>
            {!documents.length ? (
              <p className="muted">
                {t("Import documents into this project to use them here.")}
              </p>
            ) : (
              <div className="task-source-options">
                {documents.map((document) => (
                  <label key={document.id} className="task-check">
                    <input
                      type="checkbox"
                      disabled={document.status !== "ready"}
                      checked={value.document_ids.includes(document.id)}
                      onChange={(event) =>
                        patch({
                          document_ids: event.target.checked
                            ? [...value.document_ids, document.id]
                            : value.document_ids.filter(
                                (id) => id !== document.id,
                              ),
                        })
                      }
                    />
                    <span>
                      {document.name}
                      {document.status !== "ready" && (
                        <small>{t("Preparing document")}</small>
                      )}
                    </span>
                  </label>
                ))}
              </div>
            )}
            <strong>{t("Read-only folders")}</strong>
            {grants
              .filter((grant) => grant.enabled)
              .map((grant) => (
                <div className="task-grant" key={grant.id}>
                  <label className="task-check">
                    <input
                      type="checkbox"
                      checked={value.input_sources.some(
                        (source) =>
                          source.kind === "folder" &&
                          source.source_id === grant.id,
                      )}
                      onChange={(event) =>
                        patch({
                          input_sources: event.target.checked
                            ? [
                                ...value.input_sources,
                                {
                                  kind: "folder",
                                  source_id: grant.id,
                                  query: "",
                                  max_items: 25,
                                },
                              ]
                            : value.input_sources.filter(
                                (source) => source.source_id !== grant.id,
                              ),
                        })
                      }
                    />
                    <span>
                      {grant.name}
                      <small>{grant.path}</small>
                    </span>
                  </label>
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() => onRevoke(grant.id)}
                  >
                    {t("Disconnect")}
                  </button>
                </div>
              ))}
            <label>
              {t("Authorize an input folder")}
              <div className="task-folder-input">
                <input
                  value={folder}
                  onChange={(event) => setFolder(event.target.value)}
                  placeholder={t("Full folder path")}
                />
                <button
                  type="button"
                  className="button"
                  disabled={busy || !folder.trim() || !value.project_id}
                  onClick={() =>
                    void onFolder(folder).then(() => setFolder(""))
                  }
                >
                  <FolderInput size={16} />
                  {t("Allow read access")}
                </button>
              </div>
            </label>
            <p className="muted">
              {t(
                "Direct files only: up to 25 supported documents, 10 MiB each and 40 MiB total. Hidden files and common credential filenames are excluded. Use a dedicated input folder.",
              )}
            </p>
            {[
              ...connections
                .filter((item) => item.enabled && item.has_secret !== false)
                .map((item) => ({ ...item, kind: "imap" as const })),
              ...repositories.map((item) => ({
                ...item,
                kind: "repository" as const,
              })),
            ].map((item) => (
              <label className="task-check" key={`${item.kind}:${item.id}`}>
                <input
                  type="checkbox"
                  checked={value.input_sources.some(
                    (source) =>
                      source.kind === item.kind && source.source_id === item.id,
                  )}
                  onChange={(event) =>
                    patch({
                      input_sources: event.target.checked
                        ? [
                            ...value.input_sources,
                            {
                              kind: item.kind,
                              source_id: item.id,
                              query: "",
                              max_items: 20,
                            },
                          ]
                        : value.input_sources.filter(
                            (source) => source.source_id !== item.id,
                          ),
                    })
                  }
                />
                <span>
                  {item.name}
                  <small>
                    {item.kind === "imap"
                      ? t("Read-only email connection")
                      : t("Read-only repository source")}
                  </small>
                </span>
              </label>
            ))}
            {!!mcpTools.length && (
              <label>
                {t("Read-only MCP input")}
                <Select
                  value=""
                  onValueChange={(source_id) => {
                    if (
                      source_id &&
                      !value.input_sources.some(
                        (item) =>
                          item.kind === "mcp" && item.source_id === source_id,
                      )
                    )
                      patch({
                        input_sources: [
                          ...value.input_sources,
                          {
                            kind: "mcp",
                            source_id,
                            query: "{}",
                            max_items: 20,
                          },
                        ],
                      });
                  }}
                >
                  <option value="">{t("Add a permitted MCP tool")}</option>
                  {mcpTools.map((tool) => (
                    <option
                      key={tool.source_id}
                      value={tool.source_id}
                      disabled={value.input_sources.some(
                        (source) => source.source_id === tool.source_id,
                      )}
                    >
                      {tool.name}
                    </option>
                  ))}
                </Select>
                <span className="muted">
                  {t(
                    "Only tools explicitly allowed for this model and declared read-only are available. Server permissions are checked again at execution.",
                  )}
                </span>
              </label>
            )}
            {value.input_sources
              .filter((source) => source.kind === "mcp")
              .map((source) => (
                <div key={source.source_id} className="task-mcp-input">
                  <label>
                    {mcpTools.find(
                      (tool) => tool.source_id === source.source_id,
                    )?.name || t("MCP input")}
                    <textarea
                      rows={3}
                      value={source.query}
                      maxLength={1000}
                      spellCheck={false}
                      onChange={(event) =>
                        patch({
                          input_sources: value.input_sources.map((item) =>
                            item === source
                              ? { ...item, query: event.target.value }
                              : item,
                          ),
                        })
                      }
                    />
                  </label>
                  <span className="muted">
                    {t(
                      "Tool arguments as a JSON object. Do not put passwords or API keys here.",
                    )}
                  </span>
                  <details>
                    <summary>{t("Argument schema")}</summary>
                    <pre>
                      {JSON.stringify(
                        mcpTools.find(
                          (tool) => tool.source_id === source.source_id,
                        )?.input_schema || {},
                        null,
                        2,
                      )}
                    </pre>
                  </details>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() =>
                      patch({
                        input_sources: value.input_sources.filter(
                          (item) => item !== source,
                        ),
                      })
                    }
                  >
                    {t("Remove")}
                  </button>
                </div>
              ))}
            {value.input_sources
              .filter(
                (source) =>
                  source.kind === "imap" || source.kind === "repository",
              )
              .map((source) => (
                <div
                  className="task-connected-input"
                  key={`${source.kind}:${source.source_id}`}
                >
                  <label>
                    {t("Source query")}
                    <input
                      value={source.query}
                      maxLength={1000}
                      placeholder={
                        source.kind === "imap"
                          ? t("Optional email filter")
                          : t("Optional repository search")
                      }
                      onChange={(event) =>
                        patch({
                          input_sources: value.input_sources.map((item) =>
                            item === source
                              ? { ...item, query: event.target.value }
                              : item,
                          ),
                        })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() =>
                      patch({
                        input_sources: value.input_sources.filter(
                          (item) => item !== source,
                        ),
                      })
                    }
                  >
                    {t("Remove")}
                  </button>
                </div>
              ))}
            {onNavigate && (
              <button
                type="button"
                className="text-button"
                onClick={() => onNavigate("connections", value.project_id)}
              >
                <Plus size={14} />
                {t("Manage connections")}
              </button>
            )}
          </div>
        </details>
      )}
      <details className="task-disclosure" open={value.schedule.enabled}>
        <summary>
          <SlidersHorizontal size={16} />
          {t("Schedule and options")}
          <span>{value.schedule.enabled ? t("Scheduled") : t("Manual")}</span>
        </summary>
        <div className="task-disclosure-body">
          <label className="task-check">
            <input
              type="checkbox"
              checked={value.schedule.enabled}
              onChange={(event) => schedule({ enabled: event.target.checked })}
            />
            <span>{t("Run automatically while Servus is open")}</span>
          </label>
          {value.schedule.enabled && (
            <>
              <label>
                {t("When")}
                <Select
                  value={value.schedule.mode}
                  onValueChange={(mode) =>
                    schedule({
                      mode: mode as TaskDefinition["schedule"]["mode"],
                    })
                  }
                >
                  <option value="interval">{t("At an interval")}</option>
                  <option value="daily">{t("Every day")}</option>
                  <option
                    value="watch"
                    disabled={
                      !value.input_sources.some(
                        (source) => source.kind === "folder",
                      )
                    }
                  >
                    {t("When folder inputs change")}
                  </option>
                </Select>
              </label>
              {value.schedule.mode === "interval" && (
                <label>
                  {t("Minutes between runs")}
                  <input
                    type="number"
                    min={1}
                    max={10080}
                    value={value.schedule.interval_minutes}
                    onChange={(event) =>
                      schedule({ interval_minutes: Number(event.target.value) })
                    }
                  />
                </label>
              )}
              {value.schedule.mode === "daily" && (
                <div className="task-fields">
                  <label>
                    {t("Local time")}
                    <input
                      type="time"
                      value={value.schedule.local_time}
                      onChange={(event) =>
                        schedule({ local_time: event.target.value })
                      }
                    />
                  </label>
                  <label>
                    {t("Time zone")}
                    <input
                      value={value.schedule.timezone}
                      onChange={(event) =>
                        schedule({ timezone: event.target.value })
                      }
                      placeholder="Europe/Budapest"
                    />
                  </label>
                </div>
              )}
              <p className="muted">
                {t(
                  "Servus runs at most one missed occurrence after reopening. It never replays a backlog. Folder watches wait for stable changes and ignore subfolders.",
                )}
              </p>
            </>
          )}
          <div className="task-fields">
            <label className="task-check">
              <input
                type="checkbox"
                checked={value.pinned}
                onChange={(event) => patch({ pinned: event.target.checked })}
              />
              <span>{t("Pin task")}</span>
            </label>
            <label className="task-check">
              <input
                type="checkbox"
                checked={value.enabled}
                onChange={(event) => patch({ enabled: event.target.checked })}
              />
              <span>{t("Task enabled")}</span>
            </label>
          </div>
          {template?.requires_model && (
            <>
              <div className="task-fields">
                <label>
                  {t("Maximum reply tokens")}
                  <input
                    type="number"
                    min={32}
                    max={131072}
                    value={Number(value.settings.max_tokens || 2048)}
                    onChange={(event) =>
                      settings({ max_tokens: Number(event.target.value) })
                    }
                  />
                </label>
                <label>
                  {t("Creativity")}
                  <input
                    type="number"
                    min={0}
                    max={1.5}
                    step={0.1}
                    value={Number(value.settings.temperature ?? 0.2)}
                    onChange={(event) =>
                      settings({ temperature: Number(event.target.value) })
                    }
                  />
                </label>
              </div>
              <details
                className="task-disclosure"
                onToggle={(event) => setContextOpen(event.currentTarget.open)}
              >
                <summary>{t("Model context")}</summary>
                {contextOpen && (
                  <div className="task-disclosure-body">
                    <ContextSettings
                      modelId={value.model_id || ""}
                      value={contextDefaults(
                        value.settings as Partial<ContextValues>,
                      )}
                      onChange={(next) => settings(next)}
                      showCompaction={false}
                    />
                    <p className="muted">
                      {t(
                        "Task input previews are kept intact. If they do not fit, shorten the inputs or increase context.",
                      )}
                    </p>
                  </div>
                )}
              </details>
            </>
          )}
        </div>
      </details>
    </div>
  );
}
