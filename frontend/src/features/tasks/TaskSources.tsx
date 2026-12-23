import { FolderOpen, Paperclip, Plus } from "lucide-react";
import { useState } from "react";
import { t } from "../../shared/i18n";
import { useAdvancedFeatures } from "../../shared/lib/advancedFeatures";
import { Select } from "../../shared/ui/Select";
import type {
  InputGrant,
  TaskDefinition,
  TaskDocument,
  TaskMcpTool,
  TaskNavigation,
} from "./types";

export type TaskSourceProps = {
  documents: TaskDocument[];
  grants: InputGrant[];
  connections: {
    id: string;
    name: string;
    enabled: boolean;
    has_secret?: boolean;
  }[];
  repositories: { id: string; name: string; source_enabled: boolean }[];
  mcpTools: TaskMcpTool[];
  busy: boolean;
  onFolder: (path: string) => Promise<void>;
  onRevoke: (id: string) => void;
  onUpload: (file: File) => void;
  onNavigate?: TaskNavigation;
};

/** The files and folders a task reads. Email, code and other tools stay behind the expert options. */
export function TaskSources({
  value,
  patch,
  documents,
  grants,
  connections,
  repositories,
  mcpTools,
  busy,
  onFolder,
  onRevoke,
  onUpload,
  onNavigate,
}: TaskSourceProps & {
  value: TaskDefinition;
  patch: (changes: Partial<TaskDefinition>) => void;
}) {
  const advanced = useAdvancedFeatures();
  const [folder, setFolder] = useState("");
  const choose = window.servusDesktop?.chooseFolder;
  const expert =
    advanced || value.input_sources.some((s) => s.kind !== "folder");
  return (
    <section className="task-sources" aria-label={t("Files to use")}>
      <div className="task-source-buttons">
        <label className="button secondary task-upload">
          <Paperclip size={16} />
          {t("Add a file")}
          <input
            type="file"
            aria-label={t("Add a file")}
            disabled={busy}
            accept=".pdf,.docx,.xlsx,.csv,.tsv,.txt,.md,.log,.json,.png,.jpg,.jpeg,.webp"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onUpload(file);
              event.target.value = "";
            }}
          />
        </label>
        {choose && (
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() =>
              void choose().then((path) => {
                if (path) void onFolder(path);
              })
            }
          >
            <FolderOpen size={16} />
            {t("Read a folder")}
          </button>
        )}
      </div>
      {!!documents.length && (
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
                      : value.document_ids.filter((id) => id !== document.id),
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
      {grants
        .filter((grant) => grant.enabled)
        .map((grant) => (
          <div className="task-grant" key={grant.id}>
            <label className="task-check">
              <input
                type="checkbox"
                checked={value.input_sources.some(
                  (source) =>
                    source.kind === "folder" && source.source_id === grant.id,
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
      {!choose && expert && (
        <label>
          {t("Read a folder")}
          <div className="task-folder-input">
            <input
              value={folder}
              onChange={(event) => setFolder(event.target.value)}
              placeholder={t("Full folder path")}
            />
            <button
              type="button"
              className="button secondary"
              disabled={busy || !folder.trim()}
              onClick={() => void onFolder(folder).then(() => setFolder(""))}
            >
              {t("Allow reading")}
            </button>
          </div>
        </label>
      )}
      {expert && (
        <>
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
              {t("Read from a connected tool")}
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
                <option value="">{t("Add a tool")}</option>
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
                  {mcpTools.find((tool) => tool.source_id === source.source_id)
                    ?.name || t("MCP input")}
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
        </>
      )}
    </section>
  );
}
