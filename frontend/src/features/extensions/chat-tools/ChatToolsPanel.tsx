import { useState, useSyncExternalStore } from "react";
import {
  Bot,
  Boxes,
  Braces,
  FileText,
  Folder,
  FolderOpen,
  Globe,
  GraduationCap,
  Layers,
  Plug,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { api } from "../../../shared/api/client";
import { createResource } from "../../../shared/api/resource";
import { t, number } from "../../../shared/i18n";
import { toolLabel } from "../../../shared/lib/tool-labels";
import { SearchField } from "../../../shared/ui/SearchField";
import { Select } from "../../../shared/ui/Select";
import { groupForTool, toolGroups, type ChatTool } from "./catalog";
import "./chat-tools.css";

const resource = createResource<ChatTool[]>(
  (signal) => api("/assistant/tools", undefined, "GET", signal),
  [],
  0,
);
const icons: Record<string, LucideIcon> = {
  web: Globe,
  folders: FolderOpen,
  models: Boxes,
  projects: Folder,
  workflows: Workflow,
  code: Braces,
  tasks: FileText,
  training: GraduationCap,
  app: Bot,
  mcp: Plug,
  other: Layers,
};

export function ChatToolsPanel() {
  const { data, error, loading } = useSyncExternalStore(
    resource.subscribe,
    resource.getSnapshot,
  );
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const groups = toolGroups();
  const search = query.trim().toLocaleLowerCase();
  const available = groups
    .map((group) => ({
      ...group,
      items: data.filter(
        (tool) => groupForTool(tool.name, groups) === group.id,
      ),
    }))
    .filter((group) => group.items.length);
  const visible = available
    .filter((group) => category === "all" || category === group.id)
    .map((group) => ({
      ...group,
      items: group.items.filter((tool) =>
        `${toolLabel(tool.name)} ${group.title} ${tool.name} ${tool.description}`
          .toLocaleLowerCase()
          .includes(search),
      ),
    }))
    .filter((group) => group.items.length);
  const count = visible.reduce((total, group) => total + group.items.length, 0);
  return (
    <div className="chat-tools-panel">
      <div className="chat-tools-intro">
        <Bot size={24} aria-hidden="true" />
        <div>
          <h2>{t("What your assistant can do")}</h2>
          <p>
            {t(
              "Turn on Assistant in a chat to use these tools. Availability also depends on the selected model, project and permissions.",
            )}
          </p>
        </div>
      </div>
      <div className="chat-tools-toolbar">
        <SearchField
          label={t("Search chat tools")}
          value={query}
          onChange={setQuery}
          busy={loading}
        />
        <Select
          aria-label={t("Tool category")}
          value={category}
          onValueChange={setCategory}
        >
          <option value="all">{t("All categories")}</option>
          {available.map((group) => (
            <option key={group.id} value={group.id}>
              {group.title}
            </option>
          ))}
        </Select>
      </div>
      {error ? (
        <div className="chat-tools-error" role="alert">
          <p>{t("Chat tools could not be loaded.")}</p>
          <button
            className="button secondary"
            onClick={() => void resource.refresh().catch(() => {})}
          >
            {t("Retry")}
          </button>
        </div>
      ) : (
        <p className="extension-count" role="status">
          {loading && !data.length
            ? t("Loading…")
            : t("Tools: {count}", { count })}
        </p>
      )}
      {!loading && !error && !count && (
        <p className="empty-inline">{t("No matches")}</p>
      )}
      <div className="chat-tools-grid">
        {visible.map((group) => {
          const Icon = icons[group.id] ?? Layers;
          return (
            <section
              key={group.id}
              className="chat-tool-group"
              data-category={group.id}
              aria-labelledby={`tool-group-${group.id}`}
            >
              <header>
                <Icon size={20} aria-hidden="true" />
                <h3 id={`tool-group-${group.id}`}>{group.title}</h3>
                <span>{number(group.items.length)}</span>
              </header>
              {group.description && <p>{group.description}</p>}
              <div className="chat-tool-list">
                {group.items.map((tool) => (
                  <details
                    className="chat-tool"
                    key={tool.name}
                    data-tool={tool.name}
                  >
                    <summary>
                      <span className="chat-tool-label">
                        {toolLabel(tool.name)}
                      </span>
                      <span className="chat-tool-tags">
                        <span>
                          {tool.mutates
                            ? t("Can make changes")
                            : t("Read only")}
                        </span>
                        {tool.network && (
                          <Globe size={13} aria-label={t("Network access")} />
                        )}
                      </span>
                    </summary>
                    <div className="chat-tool-definition">
                      <strong>{t("Tool definition")}</strong>
                      <pre dir="ltr">{JSON.stringify(tool, null, 2)}</pre>
                    </div>
                  </details>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
