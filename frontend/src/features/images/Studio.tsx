import { t } from "../../shared/i18n";
import {
  ArrowRight,
  Check,
  CheckSquare,
  Download,
  Folder,
  FolderOpen,
  Images,
  LoaderCircle,
  Search,
  Settings2,
  Star,
  Trash2,
} from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { useState } from "react";
import type {
  Generation,
  Job,
  Model,
  Output,
  Project,
  System,
} from "../../shared/api/types";
import { imageUrl } from "../../shared/api/types";
import { useSelection } from "../../shared/hooks/useSelection";
import { BulkDelete } from "../../shared/ui/BulkDelete";
import { Select } from "../../shared/ui/Select";
import { SelectionBar, SelectionCheck } from "../../shared/ui/SelectionBar";
import { HardwareHints } from "../insights/HardwareHints";
import { Composer } from "./components/Composer";
import { useImageActions, type ImageAction } from "./hooks/useImageActions";
export function Studio({
  project,
  outputs,
  outputsLoading,
  currentJob,
  models,
  system,
  draft,
  submitting,
  setDraft,
  setPreview,
  generate,
  openFolder,
  onAddModel,
  onManage,
  onFavorite,
  favoriteBusy,
  onBulkImages,
}: {
  project: Project;
  outputs: Output[];
  outputsLoading: boolean;
  currentJob: Job | undefined;
  models: Model[];
  system: System | null;
  draft: Generation;
  submitting: boolean;
  setDraft: Dispatch<SetStateAction<Generation>>;
  setPreview: (output: Output) => void;
  generate: () => void;
  openFolder: () => void;
  onAddModel: () => void;
  onManage: () => void;
  onFavorite: (output: Output) => void;
  favoriteBusy: Set<string>;
  onBulkImages: (action: ImageAction, ids: string[]) => Promise<string>;
}) {
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState(
    () => localStorage.getItem("servus.images.sort") || "newest",
  );
  const visible = outputs
    .filter(
      (output) =>
        (!favoritesOnly || output.favorite) &&
        `${output.prompt} ${output.model_name} ${output.filename}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === "oldest"
        ? a.created_at.localeCompare(b.created_at)
        : sort === "size"
          ? (b.settings.width ?? 0) * (b.settings.height ?? 0) -
            (a.settings.width ?? 0) * (a.settings.height ?? 0)
          : b.created_at.localeCompare(a.created_at),
    );
  const selection = useSelection(
    visible,
    `${project.id}:${favoritesOnly}:${query}`,
  );
  const actions = useImageActions(project.id, onBulkImages, selection.remove);
  const busy = actions.busy || favoriteBusy.size > 0;
  return (
    <main className="studio-page">
      <HardwareHints modelId={draft.model_id} kind="image" />
      <div className="studio-heading">
        <div>
          <p className="eyebrow">{t("PROJECT STUDIO")}</p>
          <h1>{project.name}</h1>
        </div>
        <div className="heading-actions">
          <button
            className="icon-button"
            onClick={onManage}
            aria-label={t("Project settings")}
          >
            <Settings2 size={18} />
          </button>
          <button className="button secondary small" onClick={openFolder}>
            <FolderOpen size={16} />
            <span>{t("Open folder")}</span>
          </button>
        </div>
      </div>
      <div className="studio-layout">
        <section className="gallery" aria-label={t("Generated images")}>
          <div className="section-heading">
            <h2>
              {t("Your images ")}
              <span>{outputs.length}</span>
            </h2>
            <span className="gallery-saved">
              <Check size={13} />
              {t("Saved locally")}
            </span>
          </div>
          {!!outputs.length && (
            <div
              className="view-tabs gallery-tabs"
              aria-label={t("Image views")}
            >
              <button
                aria-pressed={!favoritesOnly}
                disabled={busy}
                onClick={() => setFavoritesOnly(false)}
              >
                {t("All images ")}
                <span>{outputs.length}</span>
              </button>
              <button
                aria-pressed={favoritesOnly}
                disabled={busy}
                onClick={() => setFavoritesOnly(true)}
              >
                <Star size={14} />
                {t("Favorites")}{" "}
                <span>
                  {outputs.filter((output) => output.favorite).length}
                </span>
              </button>
            </div>
          )}
          {!!outputs.length && (
            <div className="collection-tools">
              <label className="search-field">
                <Search size={16} />
                <input
                  aria-label={t("Search images")}
                  placeholder={t("Search prompts, models or filenames…")}
                  value={query}
                  disabled={busy}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <Select
                aria-label={t("Sort images")}
                disabled={busy}
                value={sort}
                onValueChange={(value) => {
                  setSort(value);
                  localStorage.setItem("servus.images.sort", value);
                }}
              >
                <option value="newest">{t("Newest first")}</option>
                <option value="oldest">{t("Oldest first")}</option>
                <option value="size">{t("Largest dimensions")}</option>
              </Select>
              {!selection.selecting && (
                <button
                  className="button secondary"
                  disabled={busy || !visible.length}
                  onClick={selection.start}
                >
                  <CheckSquare size={16} />
                  {t("Select images")}
                </button>
              )}
            </div>
          )}
          {selection.selecting && (
            <SelectionBar
              count={selection.items.length}
              total={visible.length}
              busy={busy}
              selectAll={selection.all}
              clear={selection.clear}
              finish={selection.finish}
            >
              <button
                className="button secondary"
                disabled={busy || !selection.items.length}
                onClick={() => void actions.mutate("favorite", selection.items)}
              >
                <Star size={15} />
                {t("Favorite selected")}
              </button>
              <button
                className="button secondary"
                disabled={busy || !selection.items.length}
                onClick={() =>
                  void actions.mutate("unfavorite", selection.items)
                }
              >
                {t("Unfavorite selected")}
              </button>
              <button
                className="button secondary"
                disabled={busy || !selection.items.length}
                onClick={() => void actions.download(selection.items)}
              >
                <Download size={15} />
                {t("Download selected")}
              </button>
              <button
                className="button danger-outline"
                disabled={busy || !selection.items.length || !!currentJob}
                onClick={() => actions.reviewDelete(selection.items)}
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
          {outputsLoading ? (
            <div className="gallery-empty">
              <LoaderCircle className="spin" />
              <p>{t("Opening project…")}</p>
            </div>
          ) : (favoritesOnly || query) && !visible.length ? (
            <div className="filter-empty">
              <Star size={30} />
              <h2>
                {query
                  ? t("No images match your search")
                  : t("Keep your best ideas close.")}
              </h2>
              <p>
                {query
                  ? t("Try another prompt, model or filename.")
                  : t("Star an image to find it here.")}
              </p>
              <button
                className="button secondary"
                onClick={() => {
                  setFavoritesOnly(false);
                  setQuery("");
                }}
              >
                {t("Show all images")}
              </button>
            </div>
          ) : outputs.length ? (
            <div className="image-grid">
              {currentJob && (
                <div className="generating-card">
                  <LoaderCircle className="spin" size={26} />
                  <strong>{t("Something’s taking shape.")}</strong>
                  <span>{Math.round(currentJob.progress)}%</span>
                </div>
              )}
              {visible.map((output) => (
                <div
                  className={`image-tile ${selection.selected.has(output.id) ? "is-selected" : ""}`}
                  key={output.id}
                >
                  {selection.selecting && (
                    <SelectionCheck
                      label={t("Select image {value0}", {
                        value0: output.filename,
                      })}
                      checked={selection.selected.has(output.id)}
                      disabled={busy}
                      onToggle={(range) => selection.toggle(output.id, range)}
                    />
                  )}
                  <button
                    className="image-card"
                    disabled={busy}
                    onClick={(event) =>
                      selection.selecting
                        ? selection.toggle(output.id, event.shiftKey)
                        : setPreview(output)
                    }
                  >
                    <img
                      src={imageUrl(output.id)}
                      alt={output.prompt}
                      loading="lazy"
                    />
                    <div className="image-card-caption">
                      <span>{output.prompt}</span>
                      <span>
                        {output.settings.width} × {output.settings.height}
                      </span>
                    </div>
                    <span className="image-view">
                      <ArrowRight size={17} />
                    </span>
                  </button>
                  <button
                    className={`favorite-button ${output.favorite ? "is-favorite" : ""}`}
                    aria-label={
                      output.favorite
                        ? t("Remove from favorites")
                        : t("Add to favorites")
                    }
                    aria-pressed={!!output.favorite}
                    disabled={busy || selection.selecting}
                    onClick={() => onFavorite(output)}
                  >
                    <Star
                      size={17}
                      fill={output.favorite ? "currentColor" : "none"}
                    />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div
              className={`gallery-empty ${currentJob ? "is-generating" : ""}`}
            >
              <div className="empty-canvas-icon">
                {currentJob ? (
                  <LoaderCircle size={36} className="spin" />
                ) : (
                  <Images size={38} strokeWidth={1.2} />
                )}
              </div>
              <h2>
                {currentJob
                  ? t("Your idea is taking shape.")
                  : t("A blank canvas. All yours.")}
              </h2>
              <p>
                {currentJob
                  ? currentJob.message
                  : t("Describe your first image in the prompt box.")}
              </p>
              {!currentJob && (
                <div className="prompt-starters">
                  <span>{t("NEED A STARTING POINT?")}</span>
                  {[
                    [
                      t("An alpine retreat"),
                      "A small cedar cabin beside a still alpine lake at blue hour, warm amber windows, misty mountains, cinematic landscape photography, intricate natural details",
                    ],
                    [
                      t("A quiet still life"),
                      "A handmade cobalt blue ceramic vase with a single orange poppy, warm morning sunlight, soft shadows, linen tablecloth, editorial still life photography",
                    ],
                    [
                      t("Somewhere unexpected"),
                      "A tiny orange observatory on a floating island above a sea of clouds, deep blue twilight sky, whimsical architectural illustration, detailed, atmospheric",
                    ],
                  ].map(([title, prompt]) => (
                    <button
                      key={title}
                      onClick={() =>
                        setDraft((value) => ({ ...value, prompt }))
                      }
                    >
                      {title}
                      <ArrowRight size={13} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="gallery-folder" title={project.folder}>
            <Folder size={13} />
            <span>{project.folder}</span>
          </div>
        </section>
        <Composer
          value={draft}
          models={models}
          working={submitting || !!currentJob}
          ready={!!system?.runtime_ready}
          onChange={setDraft}
          onGenerate={generate}
          onAddModel={() => onAddModel()}
        />
      </div>
      {actions.deleting && (
        <BulkDelete
          kind="images"
          items={actions.deleting.map((image) => ({
            id: image.id,
            name: image.filename,
            detail: image.prompt,
          }))}
          busy={actions.busy}
          error={actions.error}
          onClose={actions.close}
          onDelete={() => void actions.mutate("delete", actions.deleting!)}
        />
      )}
    </main>
  );
}
