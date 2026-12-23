import { t } from "../../shared/i18n";
import {
  ArrowDownWideNarrow,
  CheckSquare,
  Download,
  Ellipsis,
  Images,
  LoaderCircle,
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
import { EmptyState } from "../../shared/ui/EmptyState";
import { Menu } from "../../shared/ui/Menu";
import { SearchField } from "../../shared/ui/SearchField";
import { SelectionBar, SelectionCheck } from "../../shared/ui/SelectionBar";
import { HardwareHints } from "../insights/HardwareHints";
import { PictureModelGallery } from "../models/PictureModelGallery";
import { Composer } from "./components/Composer";
import { useImageActions, type ImageAction } from "./hooks/useImageActions";
const sorts = [
  ["newest", () => t("Newest first")],
  ["oldest", () => t("Oldest first")],
  ["size", () => t("Largest first")],
] as const;

/** Short titles for prompts that show what a good description looks like. */
const ideas = () => [
  [
    t("Cabin by a lake"),
    "A small cedar cabin beside a still alpine lake at blue hour, warm amber windows, misty mountains, cinematic landscape photography, intricate natural details",
  ],
  [
    t("Poppy in a vase"),
    "A handmade cobalt blue ceramic vase with a single orange poppy, warm morning sunlight, soft shadows, linen tablecloth, editorial still life photography",
  ],
  [
    t("Floating observatory"),
    "A tiny orange observatory on a floating island above a sea of clouds, deep blue twilight sky, whimsical architectural illustration, detailed, atmospheric",
  ],
];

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
  onAddModel,
  onModelsChanged,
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
  onAddModel: () => void;
  onModelsChanged: () => void;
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
      <div className="studio-layout">
        <section className="gallery" aria-label={t("Your pictures")}>
          {outputs.length > 1 && (
            <div className="gallery-toolbar">
              <SearchField
                label={t("Search pictures")}
                placeholder={t("Find a picture…")}
                value={query}
                onChange={setQuery}
              />
              <button
                className="chip"
                aria-pressed={favoritesOnly}
                disabled={busy}
                onClick={() => setFavoritesOnly(!favoritesOnly)}
              >
                <Star size={15} />
                {t("Favorites")}
              </button>
              <Menu
                className="icon-button"
                label={t("Picture list options")}
                items={[
                  ...sorts.map(([id, label]) => ({
                    label: label(),
                    icon: <ArrowDownWideNarrow />,
                    disabled: sort === id,
                    onSelect: () => {
                      setSort(id);
                      localStorage.setItem("servus.images.sort", id);
                    },
                  })),
                  {
                    label: t("Select pictures"),
                    icon: <CheckSquare />,
                    disabled: busy || !visible.length || selection.selecting,
                    onSelect: selection.start,
                  },
                ]}
              >
                <Ellipsis size={19} />
              </Menu>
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
            <EmptyState
              icon={<Star size={30} />}
              title={query ? t("No picture found") : t("No favorites yet")}
              text={
                query
                  ? t("Try other words.")
                  : t("Press the star on a picture to keep it here.")
              }
            >
              <button
                className="button secondary"
                onClick={() => {
                  setFavoritesOnly(false);
                  setQuery("");
                }}
              >
                {t("Show all pictures")}
              </button>
            </EmptyState>
          ) : outputs.length ? (
            <div className="image-grid">
              {currentJob && (
                <div className="generating-card">
                  <LoaderCircle className="spin" size={26} />
                  <strong>{t("Making your picture…")}</strong>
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
                    <span className="image-card-caption">{output.prompt}</span>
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
          ) : currentJob ? (
            <EmptyState
              icon={<LoaderCircle size={30} className="spin" />}
              title={t("Making your picture…")}
              text={`${Math.round(currentJob.progress)}%`}
            />
          ) : !models.some((model) => model.kind === "model") ? (
            <div className="studio-models">
              <h2>{t("First, get a picture model")}</h2>
              <p className="muted">
                {t(
                  "It draws your pictures on this computer. One download, then it works offline.",
                )}
              </p>
              <PictureModelGallery onInstalled={onModelsChanged} />
              <button className="text-button" onClick={onAddModel}>
                {t("I have my own model")}
              </button>
            </div>
          ) : (
            <EmptyState
              icon={<Images size={32} />}
              title={t("Your pictures will appear here")}
              text={t("Describe one, or start with an idea.")}
            >
              {ideas().map(([title, prompt]) => (
                <button
                  key={title}
                  className="chip"
                  onClick={() => setDraft((value) => ({ ...value, prompt }))}
                >
                  {title}
                </button>
              ))}
            </EmptyState>
          )}
        </section>
        <Composer
          value={draft}
          models={models}
          working={submitting || !!currentJob}
          ready={!!system?.runtime_ready}
          onChange={setDraft}
          onGenerate={generate}
          onAddModel={onAddModel}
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
