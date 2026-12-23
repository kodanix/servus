import { t } from "../../../shared/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAsyncAction } from "../../../shared/hooks/useAsyncAction";
import { sizeOf } from "./format";

import { api, errorMessage } from "../../../shared/api/client";

import { isActive } from "../../../shared/api/types";
import type { CatalogData, CatalogModel } from "./types";
export function useModelDatabase(initialTask = "", initialFit = "") {
  const {
    busy,
    error,
    setError,
    perform: run,
  } = useAsyncAction({
    onStart: () => setNotice(""),
    onSuccess: () => refresh(),
  });

  const [data, setData] = useState<CatalogData | null>(null);
  const [query, setQuery] = useState(""),
    [task, setTask] = useState(initialTask),
    [fit, setFit] = useState(initialFit);
  const [license, setLicense] = useState(""),
    [format, setFormat] = useState(""),
    [maxSize, setMaxSize] = useState("");
  const [metric, setMetric] = useState(""),
    [minimum, setMinimum] = useState(""),
    [sort, setSort] = useState("downloads");
  const [selected, setSelected] = useState<string | null>(null),
    [token, setToken] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingAutoRefresh, setPendingAutoRefresh] = useState<boolean | null>(
    null,
  );
  const automatic = useRef(false);
  const refresh = useCallback(async () => {
    const result = await api<CatalogData>("/catalog");
    setData(result);
    return result;
  }, []);
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const result = await api<CatalogData>("/catalog");
        if (!alive) return;
        setData(result);
        if (!automatic.current) {
          automatic.current = true;
          const age =
            Date.now() - Date.parse(result.state.attempted_at || "1970-01-01");
          if (result.preferences.auto_refresh && age > 24 * 60 * 60 * 1000) {
            await api("/catalog/refresh", {});
          }
        }
      } catch (e) {
        if (alive) setError(errorMessage(e));
      }
    };
    void poll();
    const interval = setInterval(() => void poll(), 2500);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, []);
  const items = data?.items || [];
  const metrics = [
    ...new Set(items.flatMap((m) => m.evaluations.map((e) => e.key))),
  ].sort();
  const metricValue = (m: CatalogModel) =>
    m.evaluations.find((e) => e.key === metric)?.value;
  const filtered = items
    .filter(
      (m) =>
        (!task || m.task === task) &&
        (!license || m.license === license) &&
        (!format || m.formats.includes(format)) &&
        (!fit ||
          (fit === "recommended"
            ? m.fit.recommended
            : fit === "installed"
              ? m.installed_id
              : m.runner)) &&
        (!maxSize ||
          (sizeOf(m) !== null && sizeOf(m)! <= Number(maxSize) * 1024 ** 3)) &&
        (!metric ||
          (metricValue(m) !== undefined &&
            (!minimum || metricValue(m)! >= Number(minimum)))) &&
        `${m.repo} ${m.task_label} ${m.tags.join(" ")}`
          .toLowerCase()
          .includes(query.toLowerCase().trim()),
    )
    .sort((a, b) =>
      sort === "size"
        ? (sizeOf(a) ?? Infinity) - (sizeOf(b) ?? Infinity)
        : sort === "recent"
          ? Date.parse(b.updated_at || "1970") -
            Date.parse(a.updated_at || "1970")
          : sort === "quality"
            ? (metricValue(b) ?? -Infinity) - (metricValue(a) ?? -Infinity)
            : sort === "quality-low"
              ? (metricValue(a) ?? Infinity) - (metricValue(b) ?? Infinity)
              : b.downloads - a.downloads,
    );
  const active = data?.jobs.find(isActive);
  const detail = items.find((m) => m.id === selected);

  async function setAutoRefresh(value: boolean) {
    setPendingAutoRefresh(value);
    await run(() =>
      api("/catalog/preferences", { auto_refresh: value }, "PUT"),
    );
    setPendingAutoRefresh(null);
  }

  function update(search = false) {
    void run(async () => {
      const exact = query.trim().match(/^[\w.-]+\/[\w.-]+$/);
      await api(
        "/catalog/refresh",
        search && exact
          ? { repos: [query.trim()] }
          : search
            ? { query, task, search: true }
            : {},
      );
      setNotice(
        search
          ? t(
              "Searching public Hugging Face models. Results are saved locally.",
            )
          : t("Refreshing metadata. Model weights are not downloaded."),
      );
    });
  }
  async function install(model: CatalogModel) {
    await run(async () => {
      await api("/catalog/install", { repo: model.repo, token: token || null });
      setToken("");
      setNotice(
        t("{value0} is queued. Progress appears on its model card.", {
          value0: model.name,
        }),
      );
    });
  }
  function clear() {
    setQuery("");
    setTask("");
    setFit(initialFit);
    setLicense("");
    setFormat("");
    setMaxSize("");
    setMetric("");
    setMinimum("");
    setSort("downloads");
  }
  return {
    data,
    autoRefresh: pendingAutoRefresh ?? data?.preferences.auto_refresh ?? true,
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
    selected,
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
    install,
    clear,
  };
}
export type ModelDatabaseController = ReturnType<typeof useModelDatabase>;
