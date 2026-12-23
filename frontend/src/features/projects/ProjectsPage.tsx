import {
  Archive,
  ArchiveRestore,
  ArrowDownWideNarrow,
  CheckSquare,
  Ellipsis,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  FolderPlus,
  GraduationCap,
  Images,
  Presentation,
  Settings2,
  Trash2,
  Workflow,
} from "lucide-react";
import { useState } from "react";
import type { Project, System } from "../../shared/api/types";
import { imageUrl } from "../../shared/api/types";
import { useSelection } from "../../shared/hooks/useSelection";
import { getLocale, t } from "../../shared/i18n";
import type { WorkspacePage } from "../../shared/navigation";
import { BulkDelete } from "../../shared/ui/BulkDelete";
import { EmptyState } from "../../shared/ui/EmptyState";
import { Menu } from "../../shared/ui/Menu";
import { PageHeader } from "../../shared/ui/PageHeader";
import { SearchField } from "../../shared/ui/SearchField";
import { SelectionBar, SelectionCheck } from "../../shared/ui/SelectionBar";
import { Tile } from "../../shared/ui/Tile";
import { templateIcons } from "./components/ProjectTemplatePicker";
import { useProjectActions } from "./hooks/useProjectActions";
import { useProjectTemplates } from "./hooks/useProjectTemplates";
import "./templates.css";

const sorts = [
  ["newest", () => t("Newest first")],
  ["updated", () => t("Recently updated")],
  ["name", () => t("Name A–Z")],
  ["images", () => t("Most pictures")],
] as const;

/** Start something new on top, everything started before below it. */
export function ProjectsPage({
  projects,
  system,
  onPictures,
  onAsk,
  onNavigate,
  onNew,
  onOpen,
  onManage,
  onRestore,
  beforeChange,
  onUpdated,
  onDeleted,
}: {
  projects: Project[];
  system: System | null;
  /** Opens the picture studio, with a project of its own the first time. */
  onPictures: () => Promise<void>;
  /** Opens a new chat with these words in the message box. */
  onAsk: (prompt: string) => void;
  onNavigate: (page: WorkspacePage) => void;
  onNew: () => void;
  onOpen: (project: Project) => void;
  onManage: (project: Project) => void;
  onRestore: (project: Project) => void;
  beforeChange: (ids: string[]) => Promise<void>;
  onUpdated: (items: Project[]) => void;
  onDeleted: (id: string) => void;
}) {
  const [archived, setArchived] = useState(false);
  const [query, setQuery] = useState("");
  const [opening, setOpening] = useState(false);
  const templates = useProjectTemplates();
  const [sort, setSort] = useState(
    () => localStorage.getItem("servus.projects.sort") || "newest",
  );
  const visible = projects
    .filter(
      (item) =>
        !!item.archived === archived &&
        item.name.toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : sort === "images"
          ? b.image_count - a.image_count
          : sort === "updated"
            ? b.updated_at.localeCompare(a.updated_at)
            : b.created_at.localeCompare(a.created_at),
    );
  const selection = useSelection(visible, `${archived}:${query}`);
  const actions = useProjectActions({
    beforeChange,
    onUpdated,
    onDeleted,
    onFinished: selection.remove,
  });
  const inView = projects.filter((item) => !!item.archived === archived);
  return (
    <main className="page projects-page">
      <PageHeader title={t("What do you want to make?")} />
      <div className="tile-grid">
        <Tile
          tone="violet"
          icon={<Images />}
          title={t("Pictures")}
          text={t("Describe them, tweak them, collect them")}
          disabled={opening}
          onClick={() => {
            setOpening(true);
            void onPictures().finally(() => setOpening(false));
          }}
        />
        <Tile
          tone="green"
          icon={<FileSpreadsheet />}
          title={t("Excel table")}
          text={t("With formulas, totals and charts")}
          onClick={() => onAsk(t("Make an Excel table for "))}
        />
        <Tile
          tone="blue"
          icon={<FileText />}
          title={t("Document")}
          text={t("Word or PDF, ready to send")}
          onClick={() => onAsk(t("Write a Word document about "))}
        />
        <Tile
          tone="orange"
          icon={<Presentation />}
          title={t("Presentation")}
          text={t("Slides for PowerPoint")}
          onClick={() => onAsk(t("Make a presentation about "))}
        />
        <Tile
          tone="rose"
          icon={<GraduationCap />}
          title={t("Your own picture style")}
          text={t("Teach Servus a character or a look")}
          onClick={() => onNavigate("train")}
        />
        <Tile
          tone="cyan"
          icon={<Workflow />}
          title={t("Automation")}
          text={t("Let steps run one after another")}
          onClick={() => onNavigate("automation")}
        />
        <Tile
          tone="amber"
          icon={<FolderPlus />}
          title={t("New project")}
          text={t("A folder for one topic, with its own tools")}
          onClick={onNew}
        />
      </div>
      <div className="projects-heading">
        <h2>{archived ? t("Archived projects") : t("Your projects")}</h2>
        {(inView.length > 5 || query) && (
          <SearchField
            label={t("Search projects")}
            placeholder={t("Find a project…")}
            value={query}
            onChange={setQuery}
          />
        )}
        {!!projects.length && (
          <Menu
            className="icon-button"
            label={t("Project list options")}
            items={[
              ...sorts.map(([id, label]) => ({
                label: label(),
                icon: <ArrowDownWideNarrow />,
                disabled: sort === id,
                onSelect: () => {
                  setSort(id);
                  localStorage.setItem("servus.projects.sort", id);
                },
              })),
              {
                label: t("Select projects"),
                icon: <CheckSquare />,
                disabled: !visible.length || selection.selecting,
                onSelect: selection.start,
              },
              {
                label: archived
                  ? t("Back to active projects")
                  : t("Archived projects"),
                icon: archived ? <ArchiveRestore /> : <Archive />,
                onSelect: () => {
                  setQuery("");
                  setArchived(!archived);
                },
              },
            ]}
          >
            <Ellipsis size={19} />
          </Menu>
        )}
      </div>
      {selection.selecting && (
        <SelectionBar
          count={selection.items.length}
          total={visible.length}
          busy={actions.busy}
          selectAll={selection.all}
          clear={selection.clear}
          finish={selection.finish}
        >
          <button
            className="button secondary"
            disabled={actions.busy || !selection.items.length}
            onClick={() => void actions.change(selection.items, !archived)}
          >
            {archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
            {archived ? t("Restore selected") : t("Archive selected")}
          </button>
          <button
            className="button danger-outline"
            disabled={actions.busy || !selection.items.length}
            onClick={() => void actions.reviewDelete(selection.items)}
          >
            <Trash2 size={15} />
            {t("Delete selected")}
          </button>
        </SelectionBar>
      )}
      {(actions.notice || actions.error) && (
        <p
          className={`bulk-feedback ${actions.error ? "error-inline" : ""}`}
          role={actions.error ? "alert" : "status"}
        >
          {actions.notice} {actions.error}
        </p>
      )}
      {visible.length ? (
        <div className="project-grid">
          {visible.map((item) => {
            const template = item.template_id || "text-to-image";
            const Icon = templateIcons[template];
            const pictures =
              item.image_count > 0 || template === "text-to-image";
            return (
              <article
                key={item.id}
                data-template={template}
                className={`project-card ${selection.selected.has(item.id) ? "is-selected" : ""}`}
              >
                {selection.selecting && (
                  <SelectionCheck
                    label={t("Select project {value0}", { value0: item.name })}
                    checked={selection.selected.has(item.id)}
                    disabled={actions.busy}
                    onToggle={(range) => selection.toggle(item.id, range)}
                  />
                )}
                <button
                  className="project-card-open"
                  disabled={actions.busy}
                  onClick={(event) =>
                    selection.selecting
                      ? selection.toggle(item.id, event.shiftKey)
                      : item.archived
                        ? onManage(item)
                        : onOpen(item)
                  }
                  aria-label={
                    item.archived
                      ? t("Manage {name}", { name: item.name })
                      : t("Open {name}", { name: item.name })
                  }
                >
                  <span className="project-cover">
                    {item.cover_id ? (
                      <img
                        src={imageUrl(item.cover_id)}
                        alt={t("Latest image in {value0}", {
                          value0: item.name,
                        })}
                        loading="lazy"
                      />
                    ) : (
                      <Icon size={38} strokeWidth={1.3} aria-hidden="true" />
                    )}
                  </span>
                  <span className="project-card-details">
                    <strong>{item.name}</strong>
                    <small>
                      {pictures
                        ? item.image_count === 1
                          ? t("1 picture")
                          : t("{count} pictures", { count: item.image_count })
                        : t(
                            templates.data.find(
                              (entry) => entry.id === template,
                            )?.title || "",
                          )}
                      {", "}
                      {new Date(item.updated_at).toLocaleDateString(
                        getLocale(),
                        { month: "short", day: "numeric" },
                      )}
                    </small>
                  </span>
                </button>
                <Menu
                  className="icon-button project-manage"
                  label={t("Options for {value0}", { value0: item.name })}
                  items={[
                    {
                      label: t("Settings"),
                      icon: <Settings2 />,
                      onSelect: () => onManage(item),
                    },
                    item.archived
                      ? {
                          label: t("Restore and open"),
                          icon: <ArchiveRestore />,
                          onSelect: () => onRestore(item),
                        }
                      : {
                          label: t("Archive"),
                          icon: <Archive />,
                          onSelect: () => void actions.change([item], true),
                        },
                    {
                      label: t("Delete"),
                      icon: <Trash2 />,
                      danger: true,
                      onSelect: () => void actions.reviewDelete([item]),
                    },
                  ]}
                >
                  <Ellipsis size={18} />
                </Menu>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={<FolderOpen size={30} />}
          title={
            query
              ? t("No matching projects")
              : archived
                ? t("Nothing archived")
                : t("Nothing made yet")
          }
          text={
            query
              ? t("Try another name.")
              : archived
                ? t("Projects you archive will appear here.")
                : t("Pick something above. It will be kept here.")
          }
        />
      )}
      {!!projects.length && system?.projects_dir && (
        <p className="page-footnote">
          <FolderOpen size={14} />
          <span className="path-text">{system.projects_dir}</span>
        </p>
      )}
      {actions.deleting && (
        <BulkDelete
          kind="projects"
          items={actions.deleting.map((p) => ({
            id: p.id,
            name: p.name,
            detail: p.folder,
          }))}
          ready={!!actions.review}
          busy={actions.busy}
          error={actions.error}
          note={
            actions.review?.flatMap((p) => p.preserved_models).length
              ? t("These models are kept: {names}", {
                  names: actions.review
                    .flatMap((p) => p.preserved_models)
                    .join(", "),
                })
              : undefined
          }
          onClose={actions.close}
          onDelete={() => void actions.remove()}
        />
      )}
    </main>
  );
}
