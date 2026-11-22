import { getLocale, t } from "../../../shared/i18n";

import { Select } from "../../../shared/ui/Select";

import { Copy, FolderOpen, RefreshCw } from "lucide-react";
import { api } from "../../../shared/api/client";

import { formatBytes as bytes } from "../../../shared/lib/format";
import type { ScanState } from "../types";

import type { InsightsPageController } from "../useInsightsController";
type Props = Pick<
  InsightsPageController,
  | "tab"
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
  tab,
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
      {tab === "storage" && (
        <>
          <section className="insight-panel storage-controls">
            <div>
              <h2>{t("Every item, with its location")}</h2>
              <p className="muted">
                {snapshot
                  ? t("Last scanned {value0}", {
                      value0: new Date(snapshot.scanned_at).toLocaleString(
                        getLocale(),
                      ),
                    })
                  : t("No scan yet")}{" "}
                ·{" "}
                {scan?.status === "scanning"
                  ? t("{value0} files scanned…", {
                      value0: scan.files_scanned.toLocaleString(getLocale()),
                    })
                  : t("Refresh after imports or file changes")}
              </p>
            </div>
            <label className="check-label">
              <input
                type="checkbox"
                checked={includeApp}
                onChange={(e) => setIncludeApp(e.target.checked)}
              />
              {t("Include app, shared caches & development files")}
            </label>
            <button
              className="button primary"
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
              {t("Scan storage")}
            </button>
          </section>
          <div className="storage-filter">
            <input
              aria-label={t("Search storage")}
              placeholder={t("Find a model, image, project or path…")}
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
              <option value="size">{t("File size · largest first")}</option>
              <option value="disk">{t("Size on disk")}</option>
              <option value="name">{t("Name")}</option>
            </Select>
          </div>
          <div className="insight-table-wrap">
            <table className="insight-table">
              <thead>
                <tr>
                  <th>{t("Item / location")}</th>
                  <th>{t("Category")}</th>
                  <th>{t("File size")}</th>
                  <th>{t("On disk")}</th>
                  <th>{t("Details")}</th>
                  <th>{t("Location")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.name}</strong>
                      <code title={r.path}>{r.path}</code>
                      {r.project_name && <small>{r.project_name}</small>}
                    </td>
                    <td>
                      <span className="category-chip">{t(r.category)}</span>
                    </td>
                    <td>
                      {bytes(r.size_bytes)}
                      {r.shared_bytes > 0 && (
                        <small>
                          {bytes(r.shared_bytes)}
                          {t(" counted elsewhere")}
                        </small>
                      )}
                    </td>
                    <td>{bytes(r.disk_bytes)}</td>
                    <td>
                      {r.missing
                        ? t("Missing")
                        : r.width
                          ? r.width + " × " + r.height
                          : t("{value0} files", {
                              value0: r.file_count.toLocaleString(getLocale()),
                            })}
                    </td>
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
                              await api(
                                "/insights/items/" + r.id + "/open",
                                {},
                              );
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
              {t("Show more (")}
              {rows.length - limit}
              {t(" remaining)")}
            </button>
          )}
          <p className="insight-footnote">
            {snapshot?.scope}
            {t(
              " File size is logical bytes; on-disk size reflects filesystem allocation where supported. Shared hard links are counted once. Filesystem metadata is excluded. This is not your entire drive.",
            )}
            {!!snapshot?.allocation_estimated_files &&
              t(
                " Allocation could not be measured for {value0} files; their file sizes are used as estimates.",
                { value0: snapshot.allocation_estimated_files },
              )}
          </p>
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
      )}
    </>
  );
}
