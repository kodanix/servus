import { t } from "../../../shared/i18n";
import {
  Archive,
  Download,
  History,
  LayoutGrid,
  Maximize,
  Upload,
  Workflow as WorkflowIcon,
} from "lucide-react";
import { api } from "../../../shared/api/client";

import { template } from "../catalog";

import type { AutomationPageController } from "../useAutomationController";
type Props = Pick<
  AutomationPageController,
  | "workflowId"
  | "focused"
  | "setFocused"
  | "flow"
  | "runs"
  | "tab"
  | "setTab"
  | "busy"
  | "fileInput"
  | "refresh"
  | "load"
  | "arrange"
  | "perform"
  | "exportDraft"
  | "importFile"
  | "running"
> & { openImport: () => void };
export function WorkflowToolbar({
  workflowId,
  focused,
  setFocused,
  flow,
  runs,
  tab,
  setTab,
  busy,
  fileInput,
  refresh,
  load,
  arrange,
  perform,
  exportDraft,
  importFile,
  openImport,
  running,
}: Props) {
  return (
    <>
      <div className="flow-subbar">
        <div className="flow-tabs">
          <button
            className={tab === "editor" ? "active" : ""}
            onClick={() => setTab("editor")}
          >
            <WorkflowIcon size={15} />
            {t("Editor")}
          </button>
          <button
            className={tab === "history" ? "active" : ""}
            onClick={() => setTab("history")}
          >
            <History size={15} />
            {t("Run history")}
            <span>{runs.length}</span>
          </button>
        </div>
        <div className="flow-file-actions">
          <button
            className="icon-button"
            aria-label={t("Arrange workflow")}
            title={t("Arrange workflow")}
            onClick={arrange}
          >
            <LayoutGrid size={16} />
          </button>
          <button
            className="icon-button"
            aria-label={t("Fit workflow to screen")}
            title={t("Fit workflow to screen")}
            onClick={() =>
              void flow.current?.fitView({ padding: 0.2, duration: 200 })
            }
          >
            <Maximize size={16} />
          </button>
          <button
            className="text-button"
            aria-pressed={focused}
            onClick={() => setFocused((v) => !v)}
          >
            {focused ? t("Exit focus") : t("Focus")}
          </button>
          <button
            className="text-button"
            title={t("Import workflow JSON")}
            aria-label={t("Import workflow JSON")}
            onClick={openImport}
            disabled={busy}
          >
            <Upload size={16} />
            {t("Import")}
          </button>
          <button
            className="text-button"
            title={t("Export workflow JSON")}
            aria-label={t("Export workflow JSON")}
            onClick={exportDraft}
          >
            <Download size={16} />
            {t("Export")}
          </button>
          {workflowId && (
            <button
              className="icon-button"
              title={t("Archive workflow")}
              aria-label={t("Archive workflow")}
              disabled={busy || running}
              onClick={() => {
                if (
                  window.confirm(
                    t("Archive this saved workflow? Run history will be kept."),
                  )
                )
                  void perform(async () => {
                    await api(`/automations/${workflowId}/archive`, {});
                    load(template("organize"));
                    await refresh();
                  });
              }}
            >
              <Archive size={16} />
            </button>
          )}
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".json,.servusflow,application/json,application/zip"
          className="sr-only"
          tabIndex={-1}
          aria-label={t("Workflow JSON file")}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importFile(f);
            e.target.value = "";
          }}
        />
      </div>
    </>
  );
}
