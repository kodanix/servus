import { getLocale, t } from "../../shared/i18n";

import { HardwareTab } from "./components/HardwareTab";
import { OverviewTab } from "./components/OverviewTab";
import { StorageTab } from "./components/StorageTab";

import { Download } from "lucide-react";

import { formatBytes as bytes } from "../../shared/lib/format";

import { StatCard } from "./components/StatCard";

import { RuntimePanel } from "../workspace/RuntimePanel";
import { StorageTools } from "../workspace/StorageTools";
import "./insights.css";

import { useInsightsController } from "./useInsightsController";

export function InsightsPage({
  onText,
  onActivity,
}: {
  onText: () => void;
  onActivity: () => void;
}) {
  const {
    tab,
    setTab,
    scan,
    setScan,
    usage,
    hardware,
    setHardware,
    live,
    history,
    includeApp,
    setIncludeApp,
    query,
    setQuery,
    category,
    setCategory,
    sort,
    setSort,
    error,
    notice,
    setNotice,
    busy,
    limit,
    setLimit,
    savingPreferences,
    refresh,
    run,
    snapshot,
    rows,
    exportReport,
  } = useInsightsController({ onText, onActivity });
  return (
    <main className="page insights-page">
      <div className="page-heading">
        <div>
          <h1>{t("Insights")}</h1>
          <p className="muted">
            {t("Your activity, your storage, your machine.")}
          </p>
        </div>
        <button
          className="button secondary"
          disabled={!snapshot}
          onClick={exportReport}
        >
          <Download size={16} />
          {t("Export report")}
        </button>
      </div>
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="insight-notice" role="status">
          {notice}
        </p>
      )}
      <div
        className="insight-tabs"
        role="tablist"
        aria-label={t("Insights sections")}
      >
        {[
          ["overview", t("Overview")],
          ["storage", t("Storage")],
          ["hardware", t("Hardware")],
          ["tools", t("Workspace tools")],
        ].map(([id, name]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="stat-grid" aria-label={t("Workspace statistics")}>
        <StatCard
          icon="storage"
          label={t("Workspace files")}
          value={snapshot ? bytes(snapshot.size_bytes) : t("Scanning…")}
          detail={
            snapshot
              ? t("{value0} files · {value1} on disk", {
                  value0: snapshot.file_count.toLocaleString(getLocale()),
                  value1: bytes(snapshot.disk_bytes),
                })
              : t("{value0} files found", { value0: scan?.files_scanned || 0 })
          }
          action={t("View storage")}
          onClick={() => setTab("storage")}
        />
        <StatCard
          icon="images"
          label={t("Images generated")}
          value={usage?.images.toLocaleString(getLocale()) || "0"}
          detail={t("Training runs: {training} · Workflows: {workflows}", {
            training: usage?.training_runs || 0,
            workflows: usage?.workflow_runs || 0,
          })}
          action={t("View activity")}
          onClick={() => setTab("overview")}
        />
        <StatCard
          icon="chat"
          label={t("Chat replies")}
          value={usage?.replies.toLocaleString(getLocale()) || "0"}
          detail={t("{value0} chats · {value1} recorded output tokens", {
            value0: usage?.chats || 0,
            value1: usage?.output_tokens.toLocaleString(getLocale()) || 0,
          })}
          action={t("View chat activity")}
          onClick={() => setTab("overview")}
        />
        <StatCard
          icon="compute"
          label={t("PC compute index")}
          value={
            hardware?.score?.toLocaleString(getLocale(), {
              maximumFractionDigits: 0,
            }) ?? "—"
          }
          detail={
            hardware?.score == null
              ? t("Run the optional PC benchmark")
              : t("Measured · no score ceiling")
          }
          action={t("View hardware")}
          onClick={() => setTab("hardware")}
        />
      </div>
      <OverviewTab
        tab={tab}
        usage={usage}
        history={history}
        snapshot={snapshot}
      />
      <StorageTab
        tab={tab}
        scan={scan}
        setScan={setScan}
        includeApp={includeApp}
        setIncludeApp={setIncludeApp}
        query={query}
        setQuery={setQuery}
        category={category}
        setCategory={setCategory}
        sort={sort}
        setSort={setSort}
        setNotice={setNotice}
        busy={busy}
        limit={limit}
        setLimit={setLimit}
        run={run}
        snapshot={snapshot}
        rows={rows}
      />
      {tab === "tools" && (
        <div className="workspace-tools">
          <RuntimePanel />
          <StorageTools />
          <section className="insight-panel">
            <details>
              <summary>{t("Archived pages")}</summary>
              <p className="field-hint">
                {t(
                  "Activity is retired from the main navigation. Its task history and retry controls remain available here.",
                )}
              </p>
              <button className="button secondary" onClick={onActivity}>
                {t("Open archived Activity")}
              </button>
            </details>
          </section>
        </div>
      )}
      <HardwareTab
        tab={tab}
        hardware={hardware}
        setHardware={setHardware}
        live={live}
        busy={busy}
        savingPreferences={savingPreferences}
        refresh={refresh}
        run={run}
        onText={onText}
      />
    </main>
  );
}
