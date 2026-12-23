import {
  Blocks,
  Boxes,
  ChevronDown,
  Files,
  Gauge,
  Layers3,
  LayoutGrid,
  ListChecks,
  MessageCircle,
  Palette,
  Plus,
  Settings,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { ChatList } from "../../features/chat/components/ChatList";
import { useChatList } from "../../features/chat/useChatList";
import { useRuntime } from "../../shared/api/resources";
import type { Job, System } from "../../shared/api/types";
import { t } from "../../shared/i18n";
import { friendlyModelName } from "../../shared/lib/modelNames";
import type { WorkspacePage } from "../../shared/navigation";
import { UsageRings } from "./UsageRings";

type Place = { id: WorkspacePage; label: string; icon: LucideIcon };

/** The one navigation: every place has its name, and the chats are always below it. */
export function Sidebar({
  page,
  connected,
  system,
  jobs,
  modelCount,
  setPage,
  onSettings,
  taskStatus,
  searchAction,
}: {
  page: WorkspacePage;
  connected: boolean;
  system: System | null;
  jobs: Job[];
  /** Installed chat and picture models together. */
  modelCount: number;
  setPage: (page: WorkspacePage) => void;
  onSettings: () => void;
  taskStatus: ReactNode;
  searchAction: ReactNode;
}) {
  const list = useChatList();
  const places: Place[] = [
    { id: "text", label: t("Chat"), icon: MessageCircle },
    { id: "projects", label: t("Create"), icon: Palette },
    { id: "files", label: t("Files"), icon: Files },
    { id: "models", label: t("Models"), icon: Boxes },
  ];
  const more: Place[] = [
    { id: "tasks", label: t("Tasks"), icon: ListChecks },
    { id: "automation", label: t("Automations"), icon: Workflow },
    { id: "train", label: t("Train"), icon: Layers3 },
    { id: "extensions", label: t("Add-ons"), icon: Blocks },
    { id: "insights", label: t("Performance"), icon: Gauge },
  ];
  const current = (id: WorkspacePage) =>
    page === id || (id === "projects" && page === "studio");
  const inMore = more.some((item) => current(item.id));
  const [opened, setOpened] = useState(inMore);
  const open = opened || inMore;
  const link = ({ id, label, icon: Icon }: Place) => (
    <button
      key={id}
      className={`nav-item ${current(id) ? "active" : ""}`}
      aria-current={current(id) ? "page" : undefined}
      onClick={() => setPage(id)}
    >
      <Icon size={19} aria-hidden="true" />
      {label}
    </button>
  );
  return (
    <aside className="sidebar" id="sidebar">
      <div className="sidebar-top">
        <div className="brand-row">
          <button
            className="brand"
            onClick={() => setPage("text")}
            aria-label={t("Servus home")}
          >
            <img src="/mark.png" alt="" />
            {t("Servus")}
          </button>
          {searchAction}
        </div>
        <button
          className="button primary new-chat-button"
          disabled={!connected}
          onClick={() => void list.startChat().then(() => setPage("text"))}
        >
          <Plus size={18} />
          {t("New chat")}
        </button>
        <nav aria-label={t("Main navigation")}>
          {places.map(link)}
          <button
            className="nav-item"
            aria-expanded={open}
            aria-controls="more-places"
            disabled={inMore}
            onClick={() => setOpened(!open)}
          >
            <LayoutGrid size={19} aria-hidden="true" />
            {t("More")}
            <ChevronDown size={16} className="nav-chevron" aria-hidden="true" />
          </button>
          <div className="nav-more" id="more-places" data-open={open}>
            <div>{more.map(link)}</div>
          </div>
        </nav>
      </div>
      <ChatList
        list={list}
        active={page === "text"}
        onOpen={() => setPage("text")}
      />
      <UsageRings connected={connected} onOpen={() => setPage("insights")} />
      <footer className="sidebar-footer">
        <StatusCard
          connected={connected}
          system={system}
          jobs={jobs}
          modelCount={modelCount}
          onOpen={() => setPage(modelCount ? "insights" : "models")}
        />
        {taskStatus}
        <button
          className="icon-button app-settings-button"
          aria-label={t("App settings")}
          title={t("Settings")}
          onClick={onSettings}
        >
          <Settings size={19} />
        </button>
      </footer>
    </aside>
  );
}

/** Which model is awake, in one line. The dot says the same in colour. */
function StatusCard({
  connected,
  system,
  jobs,
  modelCount,
  onOpen,
}: {
  connected: boolean;
  system: System | null;
  jobs: Job[];
  modelCount: number;
  onOpen: () => void;
}) {
  const { data: runtime } = useRuntime();
  const loading = runtime?.chat_focus?.phase === "loading";
  const answering = jobs.some((job) =>
    ["text", "assistant"].includes(job.kind),
  );
  const painting = jobs.some((job) =>
    ["generate", "create-image"].includes(job.kind),
  );
  const name =
    typeof runtime?.model_name === "string" && runtime.model_name
      ? friendlyModelName(runtime.model_name)
      : t("Servus");
  const [state, text] = !connected
    ? ["offline", t("Disconnected")]
    : painting
      ? ["busy", t("Painting")]
      : answering
        ? ["busy", t("Answering")]
        : loading
          ? ["busy", t("Waking up")]
          : !modelCount
            ? ["empty", t("No model yet")]
            : ["ready", t("Ready")];
  return (
    <button
      className="status-card"
      onClick={onOpen}
      title={system?.device || undefined}
    >
      <span className="status-avatar">
        <img src="/mark.png" alt="" />
        <span className="status-light" data-state={state} />
      </span>
      <span className="status-text">
        <strong>{name}</strong>
        <span role="status">{text}</span>
      </span>
    </button>
  );
}
