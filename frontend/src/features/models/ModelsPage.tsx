import { serverText } from "../../shared/i18n/messages";
import { t } from "../../shared/i18n";
import {
  Box,
  Check,
  ExternalLink,
  Plus,
  RotateCw,
  Search,
  Tags,
  Workflow,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import type { Model, System } from "../../shared/api/types";
import { Modal } from "../../shared/ui/Modal";
import { Select } from "../../shared/ui/Select";
import "./catalog/catalog.css";
import { ModelLabels } from "./components/ModelLabels";
import { ChatModelsSection } from "./ChatModelsSection";
import { useAdvancedFeatures } from "../../shared/lib/advancedFeatures";
const ModelDatabase = lazy(() =>
  import("./catalog/ModelDatabase").then((m) => ({
    default: m.ModelDatabase,
  })),
);
const ProvidersPage = lazy(() =>
  import("./providers/ProvidersPage").then((m) => ({
    default: m.ProvidersPage,
  })),
);

export function ModelsPage({
  initialTask = "",
  models,
  system,
  onAdd,
  onUpdated,
  onAutomate,
  onChat,
}: {
  initialTask?: string;
  models: Model[];
  system: System | null;
  onAdd: () => void;
  onUpdated: () => void;
  onAutomate: () => void;
  onChat: () => void;
}) {
  const advanced = useAdvancedFeatures();
  const [section, setSection] = useState(() =>
    ["installed", "database", "providers"].includes(
      localStorage.getItem("servus.models.section") || "",
    )
      ? localStorage.getItem("servus.models.section")!
      : "chat",
  );
  const [query, setQuery] = useState("");
  const [family, setFamily] = useState("");
  const [kind, setKind] = useState("");
  const [tag, setTag] = useState("");
  const [source, setSource] = useState("");
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [dimension, setDimension] = useState("architecture");
  const [groupId, setGroupId] = useState("");
  const [editing, setEditing] = useState<Model | null>(null);
  const [customLabels, setCustomLabels] = useState("");
  const [collections, setCollections] = useState("");
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const groups = [
    ...new Map(
      models
        .flatMap((m) => m.auto_groups || [])
        .filter((g) => g.dimension === dimension)
        .map((g) => [g.id, g]),
    ).values(),
  ];
  const tags = [
    ...new Set(
      models.flatMap((model) =>
        (model.labels || [])
          .filter(
            (label) => label.category === "tag" || label.category === "custom",
          )
          .map((label) => label.name),
      ),
    ),
  ].sort();
  const filtered = models.filter(
    (model) =>
      (!family || model.family === family) &&
      (!kind || model.kind === kind) &&
      (!source || model.source === source) &&
      (!groupId || model.auto_groups?.some((g) => g.id === groupId)) &&
      (!tag || model.labels?.some((label) => label.name === tag)) &&
      [
        model.name,
        model.repo,
        model.license,
        ...(model.labels || []).map((label) => label.name),
        ...(model.collections || []),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const hasFilters = !!(query || family || kind || tag || source || groupId);
  function clear() {
    setQuery("");
    setFamily("");
    setKind("");
    setTag("");
    setSource("");
    setGroupId("");
  }
  async function refreshLabels(id: string) {
    setRefreshing(id);
    setError("");
    try {
      await api(`/models/${id}/labels`, {});
      onUpdated();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setRefreshing(null);
    }
  }
  return (
    <main className="page models-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t("THE TOOLS BEHIND YOUR IDEAS")}</p>
          <h1>{t("Your models")}</h1>
          <p className="muted">{t("One library, ready for every project.")}</p>
        </div>
        {(section === "installed" || section === "database") && (
          <button className="button primary" onClick={onAdd}>
            <Plus size={17} />
            {t("Add model")}
          </button>
        )}
      </div>
      <div
        className="models-subnav"
        role="tablist"
        aria-label={t("Model sections")}
      >
        {["chat", "installed", "database", "providers"]
          .filter((id) => id !== "database" || advanced || section === id)
          .map((id) => (
            <button
              key={id}
              role="tab"
              aria-selected={section === id}
              onClick={() => {
                setSection(id);
                localStorage.setItem("servus.models.section", id);
              }}
            >
              {id === "chat"
                ? t("Chat models")
                : id === "installed"
                  ? t("Image models")
                  : id === "database"
                    ? t("Database")
                    : t("Providers")}
            </button>
          ))}
      </div>
      {section === "chat" ? (
        <ChatModelsSection onChat={onChat} onUpdated={onUpdated} />
      ) : section === "providers" ? (
        <Suspense
          fallback={<p className="muted">{t("Opening API connections…")}</p>}
        >
          <ProvidersPage />
        </Suspense>
      ) : section === "database" ? (
        <Suspense
          fallback={<p className="muted">{t("Opening model database?")}</p>}
        >
          <ModelDatabase initialTask={initialTask} />
        </Suspense>
      ) : (
        <>
          {models.length ? (
            <>
              <section
                className="smart-collections"
                aria-label={t("Smart collections")}
              >
                <header>
                  <div>
                    <h2>{t("Smart collections")}</h2>
                    <p>
                      {t(
                        "Organized automatically on import. Your model files stay in place.",
                      )}
                    </p>
                  </div>
                  <button className="text-button" onClick={onAutomate}>
                    <Workflow size={15} />
                    {t("Automate")}
                  </button>
                </header>
                <div
                  className="collection-dimensions"
                  aria-label={t("Group models by")}
                >
                  {["architecture", "type", "style", "source", "custom"].map(
                    (d) => (
                      <button
                        key={d}
                        className={dimension === d ? "active" : ""}
                        aria-pressed={dimension === d}
                        onClick={() => {
                          setDimension(d);
                          setGroupId("");
                        }}
                      >
                        {d === "custom"
                          ? t("My collections")
                          : d === "architecture"
                            ? t("Architecture")
                            : d === "type"
                              ? t("Type")
                              : d === "style"
                                ? t("Style")
                                : t("Source")}
                      </button>
                    ),
                  )}
                </div>
                <div className="collection-chips">
                  <button
                    className={!groupId ? "active" : ""}
                    onClick={() => setGroupId("")}
                  >
                    {t("All models")}
                    <span>{models.length}</span>
                  </button>
                  {groups.map((g) => (
                    <button
                      key={g.id}
                      title={serverText(g.reason)}
                      className={groupId === g.id ? "active" : ""}
                      onClick={() => setGroupId(groupId === g.id ? "" : g.id)}
                    >
                      {g.dimension === "custom" ? g.name : t(g.name)}
                      <span>
                        {
                          models.filter((m) =>
                            m.auto_groups?.some((value) => value.id === g.id),
                          ).length
                        }
                      </span>
                    </button>
                  ))}
                </div>
                {dimension === "style" && (
                  <p>
                    {t(
                      "Style comes from declared tags. Models without a recognized style stay Unclassified.",
                    )}
                  </p>
                )}
                {dimension === "custom" && !groups.length && (
                  <p>
                    {t(
                      "Use a model’s label button to add your own collection, or build an automation.",
                    )}
                  </p>
                )}
              </section>
              <div className="library-toolbar">
                <label className="search-field">
                  <Search size={17} />
                  <input
                    aria-label={t("Search models")}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t("Search names, labels, licenses…")}
                  />
                </label>
                <div className="filter-row">
                  <Select
                    aria-label={t("Model architecture")}
                    value={family}
                    onValueChange={(nextValue) => setFamily(nextValue)}
                  >
                    <option value="">{t("All architectures")}</option>
                    <option value="sd">{t("SD 1.x")}</option>
                    <option value="sdxl">{t("SDXL")}</option>
                    <option value="flux">{t("FLUX.1")}</option>
                  </Select>
                  <Select
                    aria-label={t("Model type")}
                    value={kind}
                    onValueChange={(nextValue) => setKind(nextValue)}
                  >
                    <option value="">{t("All types")}</option>
                    <option value="model">{t("Base models")}</option>
                    <option value="lora">{t("LoRAs")}</option>
                  </Select>
                  <Select
                    aria-label={t("Model source")}
                    value={source}
                    onValueChange={(nextValue) => setSource(nextValue)}
                  >
                    <option value="">{t("All sources")}</option>
                    <option value="huggingface">{t("Hugging Face")}</option>
                    <option value="local">{t("Local files")}</option>
                    <option value="training">{t("Trained in Servus")}</option>
                  </Select>
                  <Select
                    aria-label={t("Model tag")}
                    value={tag}
                    onValueChange={(nextValue) => setTag(nextValue)}
                  >
                    <option value="">{t("All labels")}</option>
                    {tags.map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </Select>
                  {hasFilters && (
                    <button className="text-button" onClick={clear}>
                      {t("Clear filters")}
                    </button>
                  )}
                </div>
              </div>
              <div className="section-heading">
                <h2>
                  {t("Installed locally")}{" "}
                  <span>
                    {filtered.length}
                    {hasFilters
                      ? t(" / {value0}", { value0: models.length })
                      : ""}
                  </span>
                </h2>
                <span className="muted">
                  {system?.free_gb}
                  {t(" GB free")}
                </span>
              </div>
              {filtered.length ? (
                <div className="model-list">
                  {filtered.map((item) => (
                    <article className="model-row" key={item.id}>
                      <span className="model-icon">
                        <Box size={23} />
                      </span>
                      <div className="model-row-title">
                        <h3>{item.name}</h3>
                        <p>
                          {item.repo || t("Local file")}{" "}
                          <span className="dot-divider">·</span> {item.license}
                        </p>
                        <ModelLabels labels={item.labels} />
                      </div>
                      <span className="ready-label">
                        <Check size={14} />
                        {t("Ready")}
                      </span>
                      <button
                        className="icon-button"
                        title={t("Edit labels and collections")}
                        aria-label={t("Organize {value0}", {
                          value0: item.name,
                        })}
                        onClick={() => {
                          setEditing(item);
                          setCustomLabels(
                            (item.custom_labels || []).join(", "),
                          );
                          setCollections((item.collections || []).join(", "));
                          setEditError("");
                        }}
                      >
                        <Tags size={17} />
                      </button>
                      <button
                        className="icon-button"
                        disabled={!!refreshing}
                        onClick={() => void refreshLabels(item.id)}
                        aria-label={t("Refresh labels for {value0}", {
                          value0: item.name,
                        })}
                        title={t("Re-read local metadata")}
                      >
                        <RotateCw
                          size={16}
                          className={refreshing === item.id ? "spin" : ""}
                        />
                      </button>
                      {item.repo && (
                        <a
                          className="icon-button"
                          href={`https://huggingface.co/${item.repo}`}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={t("Open {value0} model card", {
                            value0: item.name,
                          })}
                        >
                          <ExternalLink size={16} />
                        </a>
                      )}
                    </article>
                  ))}
                </div>
              ) : (
                <div className="filter-empty">
                  <Search size={25} />
                  <h2>{t("No matching models")}</h2>
                  <p>{t("Try a different label or broaden your filters.")}</p>
                  <button className="button secondary" onClick={clear}>
                    {t("Clear filters")}
                  </button>
                </div>
              )}
              <p className="label-legend">
                <span className="legend-swatch" />
                {t(" Detected properties")} <span className="publisher-dot" />
                {t(" Publisher tags")}
              </p>
              <p className="field-hint">
                {t(
                  "Labels are added automatically from model files and publisher metadata. Publisher tags describe the model; they do not guarantee what it will generate.",
                )}
              </p>
            </>
          ) : (
            <div className="welcome-empty models-empty">
              <div className="empty-model-icon">
                <Box size={42} strokeWidth={1} />
              </div>
              <h2>{t("A model makes it possible.")}</h2>
              <p>
                {t("Bring a model from Hugging Face or add a local file.")}
                <br />
                {t("Compatible models are prepared and labeled automatically.")}
              </p>
              <button className="button primary" onClick={onAdd}>
                <Plus size={17} />
                {t("Add your first model")}
              </button>
            </div>
          )}
          {error && (
            <p className="error-inline" role="alert">
              {error}
            </p>
          )}
          {editing && (
            <Modal
              title={t("Organize {value0}", { value0: editing.name })}
              onClose={() => !saving && setEditing(null)}
            >
              <form
                className="organization-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  setSaving(true);
                  setEditError("");
                  const split = (s: string) =>
                    s
                      .split(",")
                      .map((v) => v.trim())
                      .filter(Boolean);
                  void api(
                    `/models/${editing.id}/organization`,
                    {
                      labels: split(customLabels),
                      collections: split(collections),
                    },
                    "PATCH",
                  )
                    .then(() => {
                      setEditing(null);
                      onUpdated();
                    })
                    .catch((e) => setEditError(errorMessage(e)))
                    .finally(() => setSaving(false));
                }}
              >
                <p className="field-hint">
                  {t(
                    "Your labels and collections are kept when automatic metadata is refreshed.",
                  )}
                </p>
                <label>
                  {t("Custom labels")}
                  <input
                    aria-label={t("Custom labels")}
                    value={customLabels}
                    onChange={(e) => setCustomLabels(e.target.value)}
                    placeholder={t("portraits, anime")}
                  />
                  <span className="field-hint">
                    {t(
                      "Separate labels with commas. Up to 24 labels, 40 characters each.",
                    )}
                  </span>
                </label>
                <label>
                  {t("Collections")}
                  <input
                    aria-label={t("Collections")}
                    value={collections}
                    onChange={(e) => setCollections(e.target.value)}
                    placeholder={t("Character design, To try")}
                  />
                  <span className="field-hint">
                    {t(
                      "Separate collections with commas. Up to 24 names, 60 characters each.",
                    )}
                  </span>
                </label>
                {editError && (
                  <p className="error-inline" role="alert">
                    {editError}
                  </p>
                )}
                <div className="modal-actions">
                  <button
                    type="button"
                    className="button secondary"
                    disabled={saving}
                    onClick={() => setEditing(null)}
                  >
                    {t("Cancel")}
                  </button>
                  <button className="button primary" disabled={saving}>
                    {saving ? t("Saving…") : t("Save organization")}
                  </button>
                </div>
              </form>
            </Modal>
          )}
          <div className="model-library-note">
            <Box size={19} />
            <div>
              <strong>{t("Start simple. Add more when you need them.")}</strong>
              <p>
                {t(
                  "SD 1.x, SDXL, and FLUX.1 models, plus matching LoRAs. Model licenses are shown on import.",
                )}
              </p>
            </div>
          </div>
        </>
      )}
    </main>
  );
}
