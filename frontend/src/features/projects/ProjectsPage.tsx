import { getLocale, t } from "../../shared/i18n";

import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  CheckSquare,
  Folder,
  FolderOpen,
  Image,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import type { Project, System } from "../../shared/api/types";
import { imageUrl } from "../../shared/api/types";
import { useSelection } from "../../shared/hooks/useSelection";
import { BulkDelete } from "../../shared/ui/BulkDelete";
import { Select } from "../../shared/ui/Select";
import { SelectionBar, SelectionCheck } from "../../shared/ui/SelectionBar";
import { useProjectActions } from "./hooks/useProjectActions";
import { useProjectTemplates } from "./hooks/useProjectTemplates";
import { templateIcons } from "./components/ProjectTemplatePicker";
import "./templates.css";
export function ProjectsPage({
  projects,
  system,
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
  const [templateFilter, setTemplateFilter] = useState("");
  const templates = useProjectTemplates();
  const [sort, setSort] = useState(
    () => localStorage.getItem("servus.projects.sort") || "newest",
  );
  const visible = projects
    .filter(
      (item) =>
        !!item.archived === archived &&
        (!templateFilter ||
          (item.template_id || "text-to-image") === templateFilter) &&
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
  const selection = useSelection(
    visible,
    `${archived}:${query}:${templateFilter}`,
  );
  const actions = useProjectActions({
    beforeChange,
    onUpdated,
    onDeleted,
    onFinished: selection.remove,
  });
  const archivedCount = projects.filter((item) => item.archived).length;
  return (
    <main className="page projects-page">
      <div className="page-heading">
        <div>
          <h1>{t("Your projects")}</h1>
          <p className="muted">
            {t("Your images, files and saved settings, together.")}
          </p>
        </div>
        <button
          className="button primary"
          disabled={actions.busy}
          onClick={() => onNew()}
        >
          <Plus size={17} />
          {t("New project")}
        </button>
      </div>
      {!!projects.length && (
        <div className="project-toolbar">
          <div className="view-tabs" aria-label={t("Project views")}>
            <button
              disabled={actions.busy}
              aria-pressed={!archived}
              onClick={() => setArchived(false)}
            >
              {t("Active ")}
              <span>{projects.length - archivedCount}</span>
            </button>
            <button
              disabled={actions.busy}
              aria-pressed={archived}
              onClick={() => setArchived(true)}
            >
              <Archive size={14} />
              {t("Archived ")}
              <span>{archivedCount}</span>
            </button>
          </div>
          <label className="search-field">
            <Search size={16} />
            <input
              aria-label={t("Search projects")}
              placeholder={t("Find a project…")}
              disabled={actions.busy}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <Select
            aria-label={t("Filter project templates")}
            disabled={actions.busy}
            value={templateFilter}
            onValueChange={setTemplateFilter}
          >
            <option value="">{t("All templates")}</option>
            {templates.data.map((template) => (
              <option key={template.id} value={template.id}>
                {t(template.title)}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t("Sort projects")}
            disabled={actions.busy}
            value={sort}
            onValueChange={(value) => {
              setSort(value);
              localStorage.setItem("servus.projects.sort", value);
            }}
          >
            <option value="newest">{t("Newest first")}</option>
            <option value="updated">{t("Recently updated")}</option>
            <option value="name">{t("Name A–Z")}</option>
            <option value="images">{t("Most images")}</option>
          </Select>
          {!selection.selecting && (
            <button
              className="button secondary"
              disabled={!visible.length}
              onClick={selection.start}
            >
              <CheckSquare size={16} />
              {t("Select projects")}
            </button>
          )}
        </div>
      )}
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
            {archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}{" "}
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
      {archived && (
        <p className="archive-explainer">
          {t(
            "Archived projects keep their files and saved settings. Restore a project to pick up where you left off.",
          )}
        </p>
      )}
      {visible.length ? (
        <div className="project-grid">
          {visible.map((item) => (
            <article
              key={item.id}
              data-template={item.template_id || "text-to-image"}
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
                aria-label={t("{value0} {value1}", {
                  value0: item.archived ? "Manage" : "Open",
                  value1: item.name,
                })}
              >
                <div
                  className={`project-cover ${item.cover_id ? "" : "blank-cover"}`}
                >
                  {item.cover_id ? (
                    <img
                      src={imageUrl(item.cover_id)}
                      alt={t("Latest image in {value0}", { value0: item.name })}
                      loading="lazy"
                    />
                  ) : (
                    (() => {
                      const Icon =
                        templateIcons[item.template_id || "text-to-image"];
                      return <Icon size={34} strokeWidth={1.25} />;
                    })()
                  )}
                  <span className="project-open">
                    <ArrowRight size={18} />
                  </span>
                </div>
                <div className="project-card-details">
                  <h2>{item.name}</h2>
                  <span className="project-card-template">
                    {t(
                      templates.data.find(
                        (template) =>
                          template.id === (item.template_id || "text-to-image"),
                      )?.title || "",
                    )}
                  </span>
                  <span>
                    {(item.image_count > 0 ||
                      !item.template_id ||
                      item.template_id === "text-to-image") && (
                      <>
                        {item.image_count}{" "}
                        {item.image_count === 1 ? t("image") : t("images")}
                        <span className="dot-divider">·</span>
                      </>
                    )}
                    {new Date(item.created_at).toLocaleDateString(getLocale(), {
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                </div>
              </button>
              <button
                className="project-manage icon-button"
                disabled={actions.busy || selection.selecting}
                onClick={() => onManage(item)}
                aria-label={t("Settings for {value0}", { value0: item.name })}
                title={t("Project settings")}
              >
                <Settings2 size={16} />
              </button>
              {item.archived && !selection.selecting && (
                <button
                  className="project-restore button secondary"
                  onClick={() => onRestore(item)}
                  aria-label={t("Restore and open {value0}", {
                    value0: item.name,
                  })}
                >
                  <ArchiveRestore size={15} />
                  {t("Restore & open")}
                </button>
              )}
            </article>
          ))}
          {!archived && (
            <button
              className="new-project-card"
              disabled={actions.busy}
              onClick={() => onNew()}
            >
              <span>
                <Plus size={24} />
              </span>
              <strong>{t("Start something new")}</strong>
              <small>{t("A fresh folder for a fresh idea.")}</small>
            </button>
          )}
        </div>
      ) : projects.length ? (
        <div className="filter-empty">
          <Folder size={28} />
          <h2>
            {query || templateFilter
              ? t("No matching projects")
              : archived
                ? t("Nothing archived")
                : t("A little room for a new idea")}
          </h2>
          <p>
            {query || templateFilter
              ? t("Try another project name or template.")
              : archived
                ? t("Projects you archive will appear here.")
                : t("Create a project, or restore one from the archive.")}
          </p>
          {(query || templateFilter) && (
            <button
              className="button secondary"
              onClick={() => {
                setQuery("");
                setTemplateFilter("");
              }}
            >
              {t("Clear filters")}
            </button>
          )}
        </div>
      ) : (
        <div className="welcome-empty">
          <div className="empty-art" aria-hidden="true">
            <div className="art-back" />
            <div className="art-front">
              <Image size={40} strokeWidth={1} />
              <span className="art-spark">
                <Sparkles size={18} />
              </span>
            </div>
          </div>
          <h2>{t("Everything starts with an idea.")}</h2>
          <p>
            {t("Choose a template or start with a custom project.")}
            <br className="desktop-break" />
            {t(" Keep your files, settings and results together.")}
          </p>
          <button className="button primary" onClick={() => onNew()}>
            {t("Create your first project")}
            <ArrowRight size={17} />
          </button>
          <span className="quiet-note">
            {t("Projects and settings stay on your computer.")}
          </span>
        </div>
      )}
      <footer className="page-footnote">
        <FolderOpen size={14} />
        <span>
          {t("Projects saved in")}{" "}
          <span className="path-text">
            {system?.projects_dir || t("your chosen folder")}
          </span>
        </span>
      </footer>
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
              ? `Models to preserve: ${actions.review.flatMap((p) => p.preserved_models).join(", ")}`
              : undefined
          }
          onClose={actions.close}
          onDelete={() => void actions.remove()}
        />
      )}
    </main>
  );
}
