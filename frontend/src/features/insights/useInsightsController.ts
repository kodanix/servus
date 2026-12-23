import { useCallback, useEffect, useRef, useState } from "react";
import { useAsyncAction } from "../../shared/hooks/useAsyncAction";

import { api, errorMessage } from "../../shared/api/client";

import type { Hardware, ScanState, Usage } from "./types";

export type InsightsTab = "overview" | "storage" | "speed" | "history";
/** The page opens where another page pointed to, and otherwise at the start. */
function firstTab(): InsightsTab {
  const saved = localStorage.getItem("servus.insights.tab");
  localStorage.removeItem("servus.insights.tab");
  return saved === "storage" || saved === "speed" || saved === "history"
    ? saved
    : "overview";
}

export function useInsightsController() {
  const { busy, error, setError, perform: run } = useAsyncAction({});

  const [tab, setTab] = useState<InsightsTab>(firstTab),
    [scan, setScan] = useState<ScanState | null>(null),
    [usage, setUsage] = useState<Usage | null>(null),
    [hardware, setHardware] = useState<Hardware | null>(null);
  const [includeApp, setIncludeApp] = useState(false),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState("all"),
    [sort, setSort] = useState("size"),
    [notice, setNotice] = useState(""),
    [limit, setLimit] = useState(50);
  const initial = useRef(false);
  const savingPreferences = useRef(false);
  const refresh = useCallback(async () => {
    const [s, u, h] = await Promise.all([
      api<ScanState>("/insights/storage"),
      api<Usage>("/insights/usage"),
      api<Hardware>("/insights/hardware"),
    ]);
    setScan(s);
    setUsage(u);
    if (!savingPreferences.current) setHardware(h);
    if (!initial.current) {
      initial.current = true;
      if (s.status === "idle")
        setScan(await api<ScanState>("/insights/scan", { include_app: false }));
      else setIncludeApp(!!s.snapshot?.include_app);
    }
  }, []);
  useEffect(() => {
    void refresh().catch((e) => setError(errorMessage(e)));
    const timer = setInterval(() => {
      if (!document.hidden)
        void refresh().catch((e) => setError(errorMessage(e)));
    }, 5000);
    return () => clearInterval(timer);
  }, [refresh]);
  const snapshot = scan?.snapshot;
  const rows = (snapshot?.rows || [])
    .filter(
      (r) =>
        (category === "all" || r.category === category) &&
        (r.name + " " + r.path + " " + (r.project_name || ""))
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : sort === "disk"
          ? b.disk_bytes - a.disk_bytes
          : b.size_bytes - a.size_bytes,
    );
  return {
    tab,
    setTab,
    scan,
    setScan,
    usage,
    hardware,
    setHardware,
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
  };
}
export type InsightsPageController = ReturnType<typeof useInsightsController>;
