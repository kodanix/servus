import { getLocale, t } from "../../../shared/i18n";

import { formatBytes as bytes } from "../../../shared/lib/format";
import { Bars, Ring, Timeline, OutcomeDistribution } from "../Charts";

import type { InsightsPageController } from "../useInsightsController";
type Props = Pick<
  InsightsPageController,
  "tab" | "usage" | "history" | "snapshot"
>;
export function OverviewTab({ tab, usage, history, snapshot }: Props) {
  return (
    <>
      {tab === "overview" && (
        <>
          <div className="insight-grid">
            <section className="insight-panel">
              <h2>{t("Activity over 30 days")}</h2>
              <p className="muted">
                {t("Completed images and replies · UTC dates")}
              </p>
              <Timeline
                label={t("creations")}
                allowColumns
                data={(usage?.daily || []).map((d) => ({
                  date: d.date,
                  value: d.images + d.replies,
                }))}
              />
              <div className="metric-pills">
                <span>
                  {usage?.images || 0}
                  {t(" images")}
                </span>
                <span>
                  {usage?.input_tokens.toLocaleString(getLocale()) || 0}
                  {t(" input tokens")}
                </span>
                <span>
                  {usage?.measured_replies || 0}
                  {t(" replies with token counts")}
                </span>
              </div>
            </section>
            <section className="insight-panel">
              <h2>{t("Where the space goes")}</h2>
              <p className="muted">
                {t("Largest categories. Open Storage for every file and path.")}
              </p>
              {snapshot ? (
                <Ring
                  items={snapshot.categories
                    .filter((c) => c.size_bytes)
                    .map((c) => ({ name: t(c.name), value: c.size_bytes }))}
                />
              ) : (
                <p className="muted">{t("Measuring files on your machine…")}</p>
              )}
            </section>
            <section className="insight-panel">
              <h2>{t("Model activity")}</h2>
              <Bars
                data={(usage?.models || []).map((m) => ({
                  name: m.name,
                  value: m.images + m.replies,
                }))}
              />
              <p className="field-hint">
                {t("Completed images + replies, grouped by model.")}
              </p>
            </section>
            <section className="insight-panel">
              <h2>{t("Generated image dimensions")}</h2>
              <Bars
                data={(usage?.dimensions || []).map((d) => ({
                  name: d.name,
                  value: d.count,
                }))}
              />
            </section>
            <section className="insight-panel">
              <h2>{t("Job outcomes")}</h2>
              <OutcomeDistribution data={usage?.jobs || {}} />
            </section>
            <section className="insight-panel">
              <h2>{t("Storage over time")}</h2>
              <Timeline
                label={t("storage")}
                format={bytes}
                data={[...history]
                  .filter((s) => s.include_app === !!snapshot?.include_app)
                  .reverse()
                  .map((s) => ({
                    date: new Date(s.scanned_at).toLocaleString(getLocale()),
                    value: s.size_bytes,
                  }))}
              />
              <p className="field-hint">
                {t(
                  "Snapshots are recorded after scans. Only matching scan scopes are compared.",
                )}
              </p>
            </section>
          </div>
          <p className="insight-footnote">{t(usage?.note || "")}</p>
        </>
      )}
    </>
  );
}
