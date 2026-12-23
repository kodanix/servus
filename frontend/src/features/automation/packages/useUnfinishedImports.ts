import { useEffect, useState } from "react";
import { api } from "../../../shared/api/client";

export type UnfinishedImport = { id: string; name: string; status: string };

/** Shared automations that were added but still need a model or a choice. */
export function useUnfinishedImports(enabled: boolean) {
  const [imports, setImports] = useState<UnfinishedImport[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void api<UnfinishedImport[]>("/automation-packages")
      .then((items) => {
        if (alive) setImports(items.filter((item) => item.status !== "ready"));
      })
      .catch(() => {}); // The list is a shortcut; the page works without it.
    return () => {
      alive = false;
    };
  }, [enabled]);
  return imports;
}
