import { t } from "../../shared/i18n";
import { useCallback, useEffect, useState } from "react";
import { useAsyncAction } from "../../shared/hooks/useAsyncAction";
import { downloadText } from "../../shared/lib/download";

import { api, errorMessage } from "../../shared/api/client";

import type {
  Approval,
  Catalog,
  Connection,
  DeletionPreview,
  ExtensionKind,
  SelectedExtension,
  Skill,
} from "./types";
import { groupName, extensionName, extensionDescription } from "./types";

export function useExtensionsController() {
  const {
    busy,
    error,
    setError,
    perform: run,
  } = useAsyncAction({ onSuccess: () => refresh() });

  const [catalog, setCatalog] = useState<Catalog | null>(null),
    [tab, setTab] = useState("skills"),
    [query, setQuery] = useState(""),
    [model, setModel] = useState("all"),
    [group, setGroup] = useState("all"),
    [status, setStatus] = useState("all"),
    [sort, setSort] = useState("name");
  const [details, setDetails] = useState<SelectedExtension | null>(null);
  const [deletion, setDeletion] = useState<DeletionPreview | null>(null);
  const [skill, setSkill] = useState<Skill | null>(null),
    [connection, setConnection] = useState<Connection | null>(null),
    [source, setSource] = useState(""),
    [importKind, setImportKind] = useState<"skill" | "mcp">("skill"),
    [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState(""),
    [approval, setApproval] = useState<Approval | null>(null),
    [confirmation, setConfirmation] = useState("");
  const refresh = useCallback(
    async () => setCatalog(await api<Catalog>("/extensions")),
    [],
  );
  useEffect(() => {
    void refresh().catch((e) => setError(errorMessage(e)));
    const timer = setInterval(() => {
      if (!document.hidden) void refresh().catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [refresh]);

  const matches = (item: Skill | Connection) =>
    (model === "all" || item.model_ids.includes(model)) &&
    (group === "all" || groupName(item) === group) &&
    (status === "all" || (status === "enabled") === item.enabled) &&
    (
      item.name +
      " " +
      item.description +
      " " +
      extensionName(item) +
      " " +
      extensionDescription(item) +
      " " +
      groupName(item) +
      " " +
      (item.tags || []).join(" ")
    )
      .toLowerCase()
      .includes(query.toLowerCase());
  const groups = [
    ...new Set(
      [...(catalog?.skills || []), ...(catalog?.connections || [])].map(
        groupName,
      ),
    ),
  ].sort();
  const sorted = (items: (Skill | Connection)[]) =>
    items
      .filter(matches)
      .sort((a, b) =>
        sort === "updated"
          ? (b.updated_at || "").localeCompare(a.updated_at || "")
          : sort === "enabled"
            ? Number(b.enabled) - Number(a.enabled) ||
              a.name.localeCompare(b.name)
            : a.name.localeCompare(b.name),
      );
  const current =
    tab === "skills" ? catalog?.skills || [] : catalog?.connections || [];
  const visible = sorted(current);
  const selected = details && {
    ...details,
    item:
      (details.kind === "skills"
        ? catalog?.skills
        : catalog?.connections
      )?.find((item) => item.id === details.item.id) || details.item,
  };
  function clearFilters() {
    setQuery("");
    setModel("all");
    setGroup("all");
    setStatus("all");
  }
  function enable(kind: ExtensionKind, item: Skill | Connection) {
    void run(async () => {
      await api(
        "/extensions/" + kind + "/" + item.id + "/enabled",
        { enabled: !item.enabled },
        "PATCH",
      );
      setNotice(
        item.name +
          (item.enabled
            ? t(" switched off. Settings are kept.")
            : t(" switched on.")),
      );
    });
  }
  function remove(kind: ExtensionKind, item: Skill | Connection) {
    void run(async () => {
      const preview = await api<DeletionPreview>(
        "/extensions/" + kind + "/" + item.id + "/deletion",
      );
      setDetails(null);
      setDeletion(preview);
    });
  }
  function edit(kind: ExtensionKind, item: Skill | Connection) {
    setDetails(null);
    setError("");
    if (kind === "skills") setSkill(item as Skill);
    else setConnection(item as Connection);
  }
  function exportDocument(kind: ExtensionKind, item: Skill | Connection) {
    void run(async () => {
      const file = await api<{ filename: string; content: string }>(
        "/extensions/" + kind + "/" + item.id + "/document",
      );
      downloadText(file.content, file.filename);
    });
  }
  const pending = (catalog?.approvals || []).filter(
    (a) => a.status === "pending" && new Date(a.expires_at) > new Date(),
  );
  return {
    catalog,
    tab,
    setTab,
    query,
    setQuery,
    model,
    setModel,
    group,
    setGroup,
    status,
    setStatus,
    sort,
    setSort,
    details,
    setDetails,
    deletion,
    setDeletion,
    skill,
    setSkill,
    connection,
    setConnection,
    source,
    setSource,
    importKind,
    setImportKind,
    importing,
    setImporting,
    busy,
    error,
    setError,
    notice,
    setNotice,
    approval,
    setApproval,
    confirmation,
    setConfirmation,
    run,
    groups,
    current,
    visible,
    selected,
    clearFilters,
    enable,
    remove,
    edit,
    exportDocument,
    pending,
  };
}
export type ExtensionsPageController = ReturnType<
  typeof useExtensionsController
>;
