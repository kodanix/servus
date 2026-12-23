import { useState, useSyncExternalStore } from "react";
import {
  Bot,
  Boxes,
  Braces,
  FileSpreadsheet,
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
import { t } from "../../../shared/i18n";
import { toolLabel } from "../../../shared/lib/tool-labels";
import { SearchField } from "../../../shared/ui/SearchField";
import { groupForTool, toolGroups, type ChatTool } from "./catalog";
import "./chat-tools.css";

const resource = createResource<ChatTool[]>(
  (signal) => api("/assistant/tools", undefined, "GET", signal),
  [],
  0,
);
const icons: Record<string, LucideIcon> = {
  files: FileSpreadsheet,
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

const tones: Record<string, string> = {
  files: "green",
  web: "blue",
  folders: "amber",
  models: "orange",
  projects: "violet",
  workflows: "rose",
  code: "cyan",
  tasks: "teal",
  training: "violet",
  mcp: "teal",
};

export function ChatToolsPanel() {
  const { data, error, loading } = useSyncExternalStore(
    resource.subscribe,
    resource.getSnapshot,
  );
  const [query, setQuery] = useState("");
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
      <div className="chat-tools-toolbar">
        <p className="muted">
          {t("Just ask in a chat. Servus picks what it needs.")}
        </p>
        <SearchField
          label={t("Search")}
          value={query}
          onChange={setQuery}
          busy={loading}
        />
      </div>
      {error ? (
        <div className="chat-tools-error" role="alert">
          <p>{t("This list could not be loaded.")}</p>
          <button
            className="button secondary"
            onClick={() => void resource.refresh().catch(() => {})}
          >
            {t("Try again")}
          </button>
        </div>
      ) : null}
      {!loading && !error && !count && (
        <p className="empty-inline">{t("Nothing found.")}</p>
      )}
      <div className="chat-tools-grid">
        {visible.map((group) => {
          const Icon = icons[group.id] ?? Layers;
          return (
            <section
              key={group.id}
              className="chat-tool-group"
              data-category={group.id}
              data-tone={tones[group.id]}
              aria-labelledby={`tool-group-${group.id}`}
            >
              <header>
                <Icon size={20} aria-hidden="true" />
                <h3 id={`tool-group-${group.id}`}>{group.title}</h3>
              </header>
              <ul className="chat-tool-list">
                {group.items.map((tool) => (
                  <li key={tool.name} data-tool={tool.name}>
                    {toolLabel(tool.name)}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
