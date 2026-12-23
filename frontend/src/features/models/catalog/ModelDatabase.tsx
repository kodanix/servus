import { serverText } from "../../../shared/i18n/messages";
import { getLocale, t } from "../../../shared/i18n";

import { CatalogDetails } from "./components/CatalogDetails";
import { CatalogResults } from "./components/CatalogResults";
import { CatalogTask, taskAppearance } from "./components/CatalogTask";

import {
  Database,
  LoaderCircle,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Square,
} from "lucide-react";
import { api } from "../../../shared/api/client";

import { useAdvancedFeatures } from "../../../shared/lib/advancedFeatures";
import { Select } from "../../../shared/ui/Select";

import "./catalog.css";
import { useModelDatabase } from "./useModelDatabase";
import { useState } from "react";
import { TextModelsDialog } from "../../chat/TextModelsDialog";
import type { CatalogModel } from "./types";

/** What Servus can run itself, in the order people look for it. */
const KINDS = [
  "text-generation",
  "text-to-image",
  "text-to-speech",
  "automatic-speech-recognition",
  "image-text-to-text",
];

export function ModelDatabase({ initialTask = "" }: { initialTask?: string }) {
  // Everybody can search. How the list is kept and measured only matters to a few.
  const advanced = useAdvancedFeatures();
  const [ggufSource, setGgufSource] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const {
    data,
    autoRefresh,
    setAutoRefresh,
    query,
    setQuery,
    task,
    setTask,
    fit,
    setFit,
    license,
    setLicense,
    format,
    setFormat,
    maxSize,
    setMaxSize,
    metric,
    setMetric,
    minimum,
    setMinimum,
    sort,
    setSort,
    setSelected,
    token,
    setToken,
    error,
    notice,
    busy,
    items,
    metrics,
    metricValue,
    filtered,
    active,
    detail,
    run,
    update,
    install: installDirect,
    clear,
  } = useModelDatabase(initialTask, advanced ? "" : "compatible");
  const kinds = Object.entries(data?.tasks || {}).filter(
    ([id]) => KINDS.includes(id) && (advanced || id !== "image-text-to-text"),
  );
  const fitting = advanced || !fit ? items : items.filter((m) => m.runner);
  async function install(model: CatalogModel) {
    if (model.selection_required) {
      setSelected("");
      setGgufSource(
        `https://huggingface.co/${model.repo}/tree/${model.revision}`,
      );
    } else await installDirect(model);
  }
  return (
    <section className="model-database" aria-label={t("Model database")}>
      {ggufSource && (
        <TextModelsDialog
          models={[]}
          initialSource={ggufSource}
          onClose={() => setGgufSource(null)}
          onImported={() => {}}
          onUse={() => {}}
        />
      )}
      {advanced && (
        <>
          <header className="catalog-heading">
            <div>
              <h2>
                <Database size={23} />
                {t(" Model database")}
              </h2>
              <p>{t("Find a model for your next task.")}</p>
            </div>
            <button
              className="button secondary"
              onClick={() => update()}
              disabled={busy || !!active}
            >
              <RefreshCw size={15} className={active ? "spin" : ""} />
              {t(" Refresh database")}
            </button>
          </header>
          <div className="catalog-status">
            <span>
              {items.length}
              {t(" cached models ·")}{" "}
              {data?.state.last_success
                ? t("Updated {value0}", {
                    value0: new Date(data.state.last_success).toLocaleString(
                      getLocale(),
                    ),
                  })
                : t("No metadata refresh yet")}
            </span>
            <button
              className="text-button"
              aria-expanded={settingsOpen}
              aria-controls="catalog-refresh-settings"
              onClick={() => setSettingsOpen(!settingsOpen)}
            >
              {t("Refresh settings")}
            </button>
          </div>
          <div
            id="catalog-refresh-settings"
            className="catalog-refresh-settings"
            hidden={!settingsOpen}
          >
            <label className="catalog-toggle">
              <input
                type="checkbox"
                checked={autoRefresh}
                disabled={!data || busy}
                onChange={(e) => void setAutoRefresh(e.target.checked)}
              />{" "}
              {t("Refresh daily when opened")}
            </label>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="error-inline">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="catalog-notice">
          {notice}
        </p>
      )}
      {active && (
        <div className="catalog-progress">
          <div>
            <RefreshCw size={15} className="spin" />
            <span>{serverText(active.message)}</span>
            <button
              className="text-button"
              onClick={() =>
                void run(() => api(`/jobs/${active.id}/cancel`, {}))
              }
            >
              <Square size={12} />
              {t(" Stop refresh")}
            </button>
          </div>
          <progress max={100} value={active.progress} />
        </div>
      )}
      {advanced && !!data?.state.errors?.length && (
        <details className="catalog-refresh-errors">
          <summary>
            {data.state.errors.length}
            {t(" entries could not be updated")}
          </summary>
          {data.state.errors.map((e) => (
            <p key={e.repo}>
              {e.repo}: {serverText(e.message)}
            </p>
          ))}
          <p>{t("Previously cached entries are kept.")}</p>
        </details>
      )}
      <div
        className="catalog-task-shortcuts"
        role="group"
        aria-label={t("Browse model tasks")}
      >
        <button
          className="catalog-task-choice"
          aria-pressed={!task}
          onClick={() => setTask("")}
        >
          <Database size={16} />
          {t(" All tasks ")}
          <span>{fitting.length}</span>
        </button>
        {kinds.map(([id, label]) => (
          <button
            key={id}
            className={`catalog-task-choice task-${taskAppearance(id).color}`}
            aria-pressed={task === id}
            onClick={() => setTask(id)}
          >
            <CatalogTask task={id} label={t(label)} />
            <span>{fitting.filter((model) => model.task === id).length}</span>
          </button>
        ))}
      </div>
      <form
        className="catalog-search"
        onSubmit={(e) => {
          e.preventDefault();
          update(true);
        }}
      >
        <div className="search-field">
          <Search size={17} />
          <input
            aria-label={t("Search model database")}
            placeholder={t("Search model names, publishers or tags…")}
            value={query}
            maxLength={150}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button className="button primary" disabled={busy || !!active}>
          <Search size={15} />
          {t(" Search Hugging Face")}
        </button>
      </form>
      {advanced && (
        <>
          <div className="catalog-filters">
            <label>
              {t("All task types")}
              <Select
                aria-label={t("Database task")}
                value={task}
                onValueChange={setTask}
              >
                <option value="">{t("Every task")}</option>
                {Object.entries(data?.tasks || {}).map(([id, label]) => (
                  <option key={id} value={id}>
                    {t(label)}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              {t("For this workspace")}
              <Select
                aria-label={t("Database compatibility")}
                value={fit}
                onValueChange={setFit}
              >
                <option value="">{t("All models")}</option>
                <option value="recommended">
                  {t("Recommended for this PC")}
                </option>
                <option value="compatible">{t("Has a Servus importer")}</option>
                <option value="installed">{t("Installed")}</option>
              </Select>
            </label>
            <label>
              {t("Sort")}
              <Select
                aria-label={t("Sort database")}
                value={sort}
                onValueChange={setSort}
              >
                <option value="downloads">{t("Most downloaded")}</option>
                <option value="recent">{t("Recently updated")}</option>
                <option value="size">{t("Smallest download")}</option>
                <option value="quality" disabled={!metric}>
                  {t("Evaluation · highest first")}
                </option>
                <option value="quality-low" disabled={!metric}>
                  {t("Evaluation · lowest first")}
                </option>
              </Select>
            </label>
          </div>
          <details className="catalog-advanced">
            <summary>
              <SlidersHorizontal size={15} />
              {t(" Size, license & quality filters")}
            </summary>
            <div className="catalog-filters">
              <label>
                {t("License")}
                <Select value={license} onValueChange={setLicense}>
                  <option value="">{t("Any declared license")}</option>
                  {[...new Set(items.map((m) => m.license))].sort().map((l) => (
                    <option key={l}>{l}</option>
                  ))}
                </Select>
              </label>
              <label>
                {t("Format")}
                <Select value={format} onValueChange={setFormat}>
                  <option value="">{t("Any weight format")}</option>
                  {[...new Set(items.flatMap((m) => m.formats))]
                    .sort()
                    .map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                </Select>
              </label>
              <label>
                {t("Maximum download (GiB)")}
                <input
                  aria-label={t("Maximum model size")}
                  type="number"
                  min="0"
                  step="any"
                  value={maxSize}
                  onChange={(e) => setMaxSize(e.target.value)}
                  placeholder={t("No limit")}
                />
              </label>
              <label className="catalog-metric">
                {t("Published evaluation")}
                <Select
                  aria-label={t("Quality benchmark")}
                  value={metric}
                  onValueChange={(value) => {
                    setMetric(value);
                    setMinimum("");
                    if (!value) setSort("downloads");
                  }}
                >
                  <option value="">{t("Choose a benchmark to compare")}</option>
                  {metrics.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </Select>
              </label>
              <label>
                {t("Minimum reported score")}
                <input
                  aria-label={t("Minimum quality score")}
                  type="number"
                  min="0"
                  step="any"
                  disabled={!metric}
                  value={minimum}
                  onChange={(e) => setMinimum(e.target.value)}
                  placeholder={t("0 … no upper limit")}
                />
              </label>
            </div>
            <p className="field-hint">
              {t(
                "Scores keep each benchmark's original scale, with no artificial cap. Compare the same dataset and metric; lower is better for error rates. Downloads measure popularity.",
              )}
            </p>
          </details>
        </>
      )}
      <div className="catalog-results-heading">
        <span>
          <strong>{filtered.length}</strong>
          {t(" matching models")}
          {advanced &&
            task &&
            t(" · {value0}", { value0: data?.tasks[task] || task })}
        </span>
        {!advanced && (
          <button
            className="text-button"
            aria-pressed={!fit}
            onClick={() => setFit(fit ? "" : "compatible")}
          >
            {fit
              ? t("Also show models Servus cannot run")
              : t("Only show models Servus can run")}
          </button>
        )}
        {(advanced || query || task) && (
          <button className="text-button" onClick={clear}>
            {t("Clear database filters")}
          </button>
        )}
      </div>
      <CatalogResults
        advanced={advanced}
        metric={metric}
        setSelected={setSelected}
        setToken={setToken}
        busy={busy}
        metricValue={metricValue}
        filtered={filtered}
        install={install}
      />
      {((!data && !error) || (!!active && !items.length)) && (
        <div
          className="catalog-loading"
          role="status"
          aria-label={t("Loading model database")}
        >
          <LoaderCircle size={24} className="spin" />
        </div>
      )}
      {!!data && !filtered.length && !(active && !items.length) && (
        <div className="catalog-empty">
          <Database size={35} />
          <h3>
            {items.length
              ? t("No models match these filters")
              : t("Build your model database")}
          </h3>
          <p>
            {items.length
              ? t("Broaden the filters or search Hugging Face for more models.")
              : t(
                  "Refresh to fetch starter entries, or search any supported task. The database stays available offline afterward.",
                )}
          </p>
        </div>
      )}
      {advanced && (
        <p className="catalog-footnote">
          {t(
            "Recommendations use importer compatibility and estimated memory, not a claim of model quality. Search adds up to 30 public results; refresh updates up to 100 cached entries at a time.",
          )}
        </p>
      )}
      <CatalogDetails
        setSelected={setSelected}
        token={token}
        setToken={setToken}
        error={error}
        notice={notice}
        busy={busy}
        active={active}
        detail={detail}
        run={run}
        install={install}
      />
    </section>
  );
}
