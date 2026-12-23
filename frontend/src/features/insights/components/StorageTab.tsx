import { getLocale, t } from "../../../shared/i18n";

import { Select } from "../../../shared/ui/Select";

import { Copy, FolderOpen, RefreshCw } from "lucide-react";
import { api } from "../../../shared/api/client";

import { formatBytes as bytes } from "../../../shared/lib/format";
import { Ring } from "../Charts";
import type { ScanState } from "../types";

import type { InsightsPageController } from "../useInsightsController";
type Props = Pick<
  InsightsPageController,
  | "scan"
  | "setScan"
  | "includeApp"
  | "setIncludeApp"
  | "query"
  | "setQuery"
  | "category"
  | "setCategory"
  | "sort"
  | "setSort"
  | "setNotice"
  | "busy"
  | "limit"
  | "setLimit"
  | "run"
  | "snapshot"
  | "rows"
>;
export function StorageTab({
  scan,
  setScan,
  includeApp,
  setIncludeApp,
  query,
  setQuery,
  category,
  setCategory,
  sort,
  setSort,
  setNotice,
  busy,
  limit,
  setLimit,
  run,
  snapshot,
  rows,
}: Props) {
  return (
    <>
      <section className="insight-panel storage-controls">
        {snapshot ? (
          <Ring
            items={snapshot.categories
              .filter((c) => c.size_bytes)
              .map((c) => ({ name: t(c.name), value: c.size_bytes }))}
          />
        ) : (
          <p className="muted">{t("Measuring your files…")}</p>
        )}
        <div>
          <p className="muted" role="status">
            {scan?.status === "scanning"
              ? t("{value0} files counted…", {
                  value0: scan.files_scanned.toLocaleString(getLocale()),
                })
              : snapshot
                ? t("Measured {value0}", {
                    value0: new Date(snapshot.scanned_at).toLocaleString(
                      getLocale(),
                    ),
                  })
                : ""}
          </p>
          <label className="check-label">
            <input
              type="checkbox"
              checked={includeApp}
              onChange={(e) => setIncludeApp(e.target.checked)}
            />
            {t("Also count Servus itself")}
          </label>
          <button
            className="button secondary"
            disabled={scan?.status === "scanning" || busy}
            onClick={() =>
              void run(async () => {
                setScan(
                  await api<ScanState>("/insights/scan", {
                    include_app: includeApp,
                  }),
                );
              })
            }
          >
            <RefreshCw
              size={16}
              className={scan?.status === "scanning" ? "spin" : ""}
            />
            {t("Measure again")}
          </button>
        </div>
      </section>
      <div className="storage-filter">
        <input
          aria-label={t("Search storage")}
          placeholder={t("Find a file")}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(50);
          }}
        />
        <Select
          aria-label={t("Storage category")}
          value={category}
          onValueChange={(nextValue) => {
            setCategory(nextValue);
            setLimit(50);
          }}
        >
          <option value="all">{t("All categories")}</option>
          {snapshot?.categories.map((c) => (
            <option key={c.name} value={c.name}>
              {t(c.name)}
            </option>
          ))}
        </Select>
        <Select
          aria-label={t("Sort storage")}
          value={sort}
          onValueChange={(nextValue) => setSort(nextValue)}
        >
          <option value="size">{t("Largest first")}</option>
          <option value="name">{t("Name")}</option>
        </Select>
      </div>
      <div className="insight-table-wrap">
        <table className="insight-table">
          <thead>
            <tr>
              <th>{t("Name")}</th>
              <th>{t("Kind")}</th>
              <th>{t("Size")}</th>
              <th>
                <span className="sr-only">{t("Actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((r) => (
              <tr key={r.id}>
                <td>
                  <strong>{r.name === r.category ? t(r.name) : r.name}</strong>
                  <code title={r.path}>{r.path}</code>
                  {r.project_name && <small>{r.project_name}</small>}
                </td>
                <td>
                  <span className="category-chip">{t(r.category)}</span>
                </td>
                <td>{r.missing ? t("Missing") : bytes(r.size_bytes)}</td>
                <td>
                  <div className="row-actions">
                    <button
                      className="icon-button"
                      aria-label={t("Copy path for {value0}", {
                        value0: r.name,
                      })}
                      onClick={() =>
                        void run(async () => {
                          await navigator.clipboard.writeText(r.path);
                          setNotice(t("Path copied."));
                        })
                      }
                    >
                      <Copy size={15} />
                    </button>
                    <button
                      className="icon-button"
                      disabled={r.missing}
                      aria-label={t("Open folder for {value0}", {
                        value0: r.name,
                      })}
                      onClick={() =>
                        void run(async () => {
                          await api("/insights/items/" + r.id + "/open", {});
                        })
                      }
                    >
                      <FolderOpen size={15} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="insight-empty">
            {snapshot
              ? t("No items match these filters.")
              : t("Your storage scan is running.")}
          </p>
        )}
      </div>
      {rows.length > limit && (
        <button
          className="button secondary"
          onClick={() => setLimit((n) => n + 100)}
        >
          {t("Show more")}
        </button>
      )}
      {!!snapshot?.warnings.length && (
        <details className="insight-panel">
          <summary>
            {t("Scan notes ({count})", { count: snapshot.warnings.length })}
          </summary>
          {snapshot.warnings.map((w, i) => (
            <p key={i} className="path-note">
              {t(w)}
            </p>
          ))}
        </details>
      )}
      {scan?.error && <p role="alert">{t(scan.error)}</p>}
    </>
  );
}
