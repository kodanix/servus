import { useCallback, useEffect, useRef, useState } from "react";
import { useAsyncAction } from "../../shared/hooks/useAsyncAction";
import { downloadJson } from "../../shared/lib/download";

import { api, errorMessage } from "../../shared/api/client";
import { useHardware } from "../../shared/api/resources";

import type { Hardware, Live, ScanState, Snapshot, Usage } from "./types";

export function useInsightsController({
  onText,
  onActivity,
}: {
  onText: () => void;
  onActivity: () => void;
}) {
  const { busy, error, setError, perform: run } = useAsyncAction({});
  const { data: liveSample } = useHardware();

  const [tab, setTab] = useState(
      () => localStorage.getItem("servus.insights.tab") || "overview",
    ),
    [scan, setScan] = useState<ScanState | null>(null),
    [usage, setUsage] = useState<Usage | null>(null),
    [hardware, setHardware] = useState<Hardware | null>(null),
    [live, setLive] = useState<Live[]>([]),
    [history, setHistory] = useState<Snapshot[]>([]);
  const [includeApp, setIncludeApp] = useState(false),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState("all"),
    [sort, setSort] = useState("size"),
    [notice, setNotice] = useState(""),
    [limit, setLimit] = useState(50);
  const initial = useRef(false);
  const savingPreferences = useRef(false);
  const refresh = useCallback(async () => {
    const [s, u, h, history] = await Promise.all([
      api<ScanState>("/insights/storage"),
      api<Usage>("/insights/usage"),
      api<Hardware>("/insights/hardware"),
      api<Snapshot[]>("/insights/history"),
    ]);
    setScan(s);
    setUsage(u);
    if (!savingPreferences.current) setHardware(h);
    setHistory(history);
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
  useEffect(() => {
    if (liveSample)
      setLive((list) =>
        list.at(-1)?.timestamp === liveSample.timestamp
          ? list
          : [...list.slice(-29), liveSample],
      );
  }, [liveSample]);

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
  const exportReport = () =>
    downloadJson(
      { storage: snapshot, usage, hardware },
      "servus-insights.json",
    );
  return {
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
    onText,
    onActivity,
  };
}
export type InsightsPageController = ReturnType<typeof useInsightsController>;
