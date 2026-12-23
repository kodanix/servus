import { statusLabel } from "../../shared/lib/status";
import { t } from "../../shared/i18n";
import { WorkflowCanvas } from "./components/WorkflowCanvas";
import { WorkflowHistory } from "./components/WorkflowHistory";
import { WorkflowReview } from "./components/WorkflowReview";
import { WorkflowEnvironment } from "./components/WorkflowEnvironment";

import { Menu } from "../../shared/ui/Menu";
import { useAdvancedFeatures } from "../../shared/lib/advancedFeatures";
import { serverText } from "../../shared/i18n/messages";
import { AutomationHome } from "./AutomationHome";

import "@xyflow/react/dist/style.css";
import {
  ArrowLeft,
  Check,
  Download,
  Ellipsis,
  LayoutGrid,
  LoaderCircle,
  Play,
  Shield,
} from "lucide-react";
import { api } from "../../shared/api/client";
import type { Model, Project } from "../../shared/api/types";

import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { Modal } from "../../shared/ui/Modal";

import { template } from "./catalog";
import type { Plan, Workflow } from "./types";
import { useAutomationController } from "./useAutomationController";
import { cleanWorkflow, OPEN_KEY } from "./workflow";
import { WorkflowSharing } from "./packages/WorkflowSharing";
import { useUnfinishedImports } from "./packages/useUnfinishedImports";
import { AgentsPanel } from "./agents/AgentsPanel";
import { useEffect, useState } from "react";

export function AutomationPage({
  models,
  projects,
  projectId,
  onChanged,
  onNewProject,
  onOpenProject,
}: {
  models: Model[];
  projects: Project[];
  projectId: string | null;
  onChanged: () => void;
  onNewProject: () => void;
  onOpenProject: (p: Project) => void;
}) {
  const {
    dedicatedEnvironment,
    setDedicatedEnvironment,
    workflowId,
    name,
    setName,
    graph,
    setGraph,
    selected,
    setSelected,
    workflows,
    textModels,
    runs,
    runId,
    setRunId,
    tab,
    setTab,
    flow,
    fileInput,
    palette,
    setPalette,
    review,
    setReview,
    busy,
    error,
    notice,
    setNotice,
    canvasKey,
    workflow,
    dirty,
    edited,
    run,
    refresh,
    load,
    replace,
    leaving,
    setLeaving,
    discard,
    canConnect,
    connect,
    addStep,
    arrange,
    save,
    perform,
    exportDraft,
    importFile,
    sharing,
    setSharing,
    packageFile,
    setPackageFile,
    selectedNode,
    running,
    displayNodes,
  } = useAutomationController({
    models,
    projects,
    projectId,
    onChanged,
    onNewProject,
    onOpenProject,
  });
  const [packageId, setPackageId] = useState<string | null>(null);
  const [agentsOpen, setAgentsOpen] = useState(false);
  const [environmentOpen, setEnvironmentOpen] = useState(false);
  const advanced = useAdvancedFeatures();
  // A result opened from elsewhere goes straight to it; otherwise the page starts at the list.
  const [editing, setEditing] = useState(() => tab === "history");
  const imports = useUnfinishedImports(!editing && !sharing);
  const openImport = () => replace(() => fileInput.current?.click());
  const edit = (next: Workflow, copy = false) =>
    replace(() => {
      load(next, copy);
      setEditing(true);
    });
  useEffect(() => {
    // An automation the assistant made, opened from its card in a chat.
    const made = localStorage.getItem(OPEN_KEY);
    localStorage.removeItem(OPEN_KEY);
    if (made) edit(JSON.parse(made) as Workflow);
    // Only once, when the page opens.
  }, []);
  function start() {
    void perform(async () => {
      const saved = await save();
      const plan = await api<Plan>(
        "/automations/preview",
        cleanWorkflow(saved),
      );
      setReview({ plan, workflow: saved });
    });
  }
  return (
    <main className={`page automation-page ${editing ? "is-editing" : ""}`}>
      <input
        ref={fileInput}
        type="file"
        accept=".json,.servusflow,application/json,application/zip"
        className="sr-only"
        tabIndex={-1}
        aria-label={t("Automation file")}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f)
            void importFile(f).then((opened) => {
              if (opened) setEditing(true);
            });
          e.target.value = "";
        }}
      />
      {editing ? (
        <header className="flow-bar">
          <button
            className="icon-button"
            aria-label={t("All automations")}
            title={t("All automations")}
            onClick={() => setEditing(false)}
          >
            <ArrowLeft size={18} />
          </button>
          <div className="flow-title">
            <input
              aria-label={t("Automation name")}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <small role="status">
              {dirty ? t("Not saved yet") : t("Saved")}
            </small>
          </div>
          <div className="segments" role="group" aria-label={t("Show")}>
            <button
              aria-pressed={tab === "editor"}
              onClick={() => setTab("editor")}
            >
              {t("Steps")}
            </button>
            <button
              aria-pressed={tab === "history"}
              onClick={() => setTab("history")}
            >
              {t("Results")}
            </button>
          </div>
          <Menu
            className="icon-button"
            label={t("More")}
            items={[
              {
                label: t("Tidy up the steps"),
                icon: <LayoutGrid />,
                onSelect: arrange,
              },
              {
                label: t("Save as a file"),
                icon: <Download />,
                onSelect: exportDraft,
              },
              advanced && {
                label: t("Where it runs"),
                icon: <Shield />,
                onSelect: () => setEnvironmentOpen(true),
              },
            ]}
          >
            <Ellipsis size={18} />
          </Menu>
          <button
            className="button secondary"
            disabled={busy || !dirty}
            onClick={() =>
              void perform(async () => {
                await save();
              })
            }
          >
            {t("Save")}
          </button>
          <button
            className="button primary"
            disabled={busy || running || !graph.nodes.length}
            onClick={start}
          >
            <Play size={16} />
            {t("Start")}
          </button>
        </header>
      ) : (
        <AutomationHome
          workflows={workflows}
          runs={runs}
          draft={edited ? name : null}
          onDraft={() => {
            setTab("editor");
            setEditing(true);
          }}
          onDiscard={discard}
          imports={sharing ? null : imports}
          onContinue={(id) => {
            setPackageId(id);
            setSharing("import");
          }}
          onAgents={() => setAgentsOpen(true)}
          onImport={openImport}
          onOpen={(item) => edit(item)}
          onCopy={(item) => edit(item, true)}
          onDelete={async (item) => {
            await api(`/automations/${item.id}/archive`, {});
            await refresh();
          }}
          onBlank={() =>
            edit({
              ...template("write"),
              name: t("My automation"),
              nodes: [],
              edges: [],
            })
          }
          onTemplate={(type) =>
            edit(
              template(
                type,
                projects.find((p) => p.id === projectId && !p.archived)?.id ||
                  projects.find((p) => !p.archived)?.id,
                models.find((m) => m.kind === "model")?.id,
                textModels[0]?.id,
              ),
            )
          }
        />
      )}
      {leaving && (
        <ConfirmDialog
          title={t("Throw away your changes?")}
          action={t("Throw away")}
          onClose={() => setLeaving(null)}
          onConfirm={async () => leaving()}
        >
          {t("“{name}” has changes that are not saved.", {
            name: name || t("Untitled"),
          })}
        </ConfirmDialog>
      )}
      {agentsOpen && <AgentsPanel onClose={() => setAgentsOpen(false)} />}
      {environmentOpen && (
        <Modal
          title={t("Where it runs")}
          onClose={() => setEnvironmentOpen(false)}
        >
          <WorkflowEnvironment
            id={workflowId}
            enabled={dedicatedEnvironment}
            onEnable={() => setDedicatedEnvironment(true)}
            onOpen={(id) => {
              const project = projects.find((p) => p.id === id);
              if (project) onOpenProject(project);
            }}
          />
        </Modal>
      )}
      {(error || notice) && (
        <p
          className={error ? "error-inline" : "flow-notice"}
          role={error ? "alert" : "status"}
        >
          {error || notice}
        </p>
      )}
      {!editing ? null : tab === "editor" ? (
        <>
          <WorkflowCanvas
            graph={graph}
            setGraph={setGraph}
            selected={selected}
            setSelected={setSelected}
            textModels={textModels}
            flow={flow}
            palette={palette}
            setPalette={setPalette}
            canvasKey={canvasKey}
            canConnect={canConnect}
            connect={connect}
            addStep={addStep}
            selectedNode={selectedNode}
            displayNodes={displayNodes}
            models={models}
            projects={projects}
            onNewProject={onNewProject}
          />
          {run && (
            <div className="flow-current-run">
              <div>
                <span className={`run-status ${run.status}`}>
                  {running ? (
                    <LoaderCircle size={14} className="spin" />
                  ) : run.status === "completed" ? (
                    <Check size={14} />
                  ) : null}
                  {statusLabel(run.status)}
                </span>
                <strong>{run.name}</strong>
                <p>{serverText(run.message)}</p>
              </div>
              <div className="run-progress">
                <span>{Math.round(run.progress)}%</span>
                <div className="progress-track">
                  <span style={{ width: `${run.progress}%` }} />
                </div>
              </div>
              {running ? (
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() =>
                    void perform(async () => {
                      await api(`/automations/runs/${run.id}/cancel`, {});
                      await refresh();
                    })
                  }
                >
                  {t("Stop")}
                </button>
              ) : (
                <button
                  className="text-button"
                  onClick={() => setTab("history")}
                >
                  {t("Show results")}
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <WorkflowHistory
          runs={runs}
          runId={runId}
          busy={busy}
          refresh={refresh}
          load={load}
          replace={replace}
          perform={perform}
          projects={projects}
          onOpenProject={onOpenProject}
        />
      )}
      <WorkflowReview
        setRunId={setRunId}
        setTab={setTab}
        review={review}
        setReview={setReview}
        busy={busy}
        error={error}
        refresh={refresh}
        save={save}
        perform={perform}
        onChanged={onChanged}
      />
      {sharing && (
        <WorkflowSharing
          mode={sharing}
          file={packageFile}
          resume={packageId}
          workflow={workflow}
          workflowId={workflowId}
          onClose={() => {
            setSharing(null);
            setPackageFile(undefined);
            setPackageId(null);
          }}
          onImported={async (saved) => {
            load(saved);
            setEditing(true);
            await refresh();
            setNotice(t("Automation imported and saved locally."));
            onChanged();
          }}
        />
      )}
    </main>
  );
}
