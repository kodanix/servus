import { t } from "../../shared/i18n";
import { PageHeader } from "../../shared/ui/PageHeader";
import { Tabs } from "../../shared/ui/Tabs";
import { History, type ActivityJob } from "../workspace/History";
import { OverviewTab } from "./components/OverviewTab";
import { SpeedTab } from "./components/SpeedTab";
import { StorageTab } from "./components/StorageTab";
import "./insights.css";
import { useInsightsController } from "./useInsightsController";

export function InsightsPage({
  onOpen,
}: {
  onOpen: (job: ActivityJob) => void;
}) {
  const insights = useInsightsController();
  const { tab, setTab, error, notice } = insights;
  return (
    <main className="page insights-page">
      <PageHeader
        title={t("Performance")}
        description={t("How your computer is doing, and what Servus did.")}
      />
      <Tabs
        label={t("Performance sections")}
        idPrefix="insights"
        value={tab}
        onChange={setTab}
        items={[
          { id: "overview", label: t("Now") },
          { id: "storage", label: t("Storage") },
          { id: "speed", label: t("Speed test") },
          { id: "history", label: t("History") },
        ]}
      />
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
        key={tab}
        className="tab-panel"
        role="tabpanel"
        id={`insights-panel-${tab}`}
        aria-labelledby={`insights-tab-${tab}`}
      >
        {tab === "overview" ? (
          <OverviewTab {...insights} />
        ) : tab === "storage" ? (
          <StorageTab {...insights} />
        ) : tab === "speed" ? (
          <SpeedTab {...insights} />
        ) : (
          <History onOpen={onOpen} />
        )}
      </div>
    </main>
  );
}
