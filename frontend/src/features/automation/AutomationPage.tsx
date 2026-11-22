import { statusLabel } from "../../shared/lib/status";
import { t } from "../../shared/i18n";
import { WorkflowCanvas } from "./components/WorkflowCanvas";
import { WorkflowHistory } from "./components/WorkflowHistory";
import { WorkflowReview } from "./components/WorkflowReview";
import { WorkflowToolbar } from "./components/WorkflowToolbar";
import { WorkflowEnvironment } from "./components/WorkflowEnvironment";
import { cleanWorkflow } from "./workflow";

import { Select } from "../../shared/ui/Select";

import "@xyflow/react/dist/style.css";
import {
  ArrowRight,
  Bot,
  Check,
  LoaderCircle,
  Play,
  Plus,
  Save,
  Workflow as WorkflowIcon,
} from "lucide-react";
import { api } from "../../shared/api/client";
import type { Model, Project } from "../../shared/api/types";

import { Modal } from "../../shared/ui/Modal";

import { catalog, template, templates as workflowTemplates } from "./catalog";
import type { Plan } from "./types";
import { useAutomationController } from "./useAutomationController";
import { WorkflowSharing } from "./packages/WorkflowSharing";
import { AgentsPanel } from "./agents/AgentsPanel";
import { useState } from "react";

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
  const [agentsOpen, setAgentsOpen] = useState(false);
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
    focused,
    setFocused,
    flow,
    runs,
    runId,
    setRunId,
    tab,
    setTab,
    palette,
    setPalette,
    templates,
    setTemplates,
    review,
    setReview,
    busy,
    error,
    notice,
    setNotice,
    canvasKey,
    fileInput,
    workflow,
    dirty,
    run,
    refresh,
    load,
    canReplace,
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
  return (
    <main className={`page automation-page${focused ? " flow-focused" : ""}`}>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t("A LITTLE LESS REPETITION")}</p>
          <h1>
            {t("Automation ")}
            <span className="beta-badge">{t("BETA")}</span>
          </h1>
          <p className="muted">
            {t("Connect a few steps. Let Servus take it from there.")}
          </p>
        </div>
        <div
          className="flow-heading-actions"
          role="group"
          aria-label={t("Automation actions")}
        >
          <button
            className="button secondary"
            onClick={() => setAgentsOpen(true)}
          >
            <Bot size={16} />
            {t("Agents")}
          </button>
          <button className="button primary" onClick={() => setTemplates(true)}>
            <Plus size={16} />
            {t("New workflow")}
          </button>
        </div>
      </div>
      {agentsOpen && <AgentsPanel onClose={() => setAgentsOpen(false)} />}
      <div className="automation-intro">
        <WorkflowIcon size={19} />
        <span>
          {t(
            "Start with a template or build your own. Review its models and actions, then run when you’re ready.",
          )}
        </span>
        <span className="local-pill">{t("Manual triggers")}</span>
      </div>
      <WorkflowEnvironment
        id={workflowId}
        enabled={dedicatedEnvironment}
        onEnable={() => setDedicatedEnvironment(true)}
        onOpen={(id) => {
          const project = projects.find((p) => p.id === id);
          if (project) onOpenProject(project);
        }}
      />
      <div className="flow-toolbar">
        <div className="flow-title">
          <input
            aria-label={t("Workflow name")}
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <span className="draft-label">
            {dirty ? t("Draft · kept in this browser") : t("Saved locally")}
          </span>
        </div>
        <div className="flow-actions">
          <Select
            aria-label={t("Open saved workflow")}
            value={workflowId || ""}
            onValueChange={(nextValue) => {
              const w = workflows.find((w) => w.id === nextValue);
              if (w && canReplace()) load(w);
            }}
          >
            <option value="" disabled>
              {t("Saved workflows")}
            </option>
            {workflows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </Select>
          <button
            className="button secondary"
            disabled={busy}
            onClick={() =>
              void perform(async () => {
                await save();
                setNotice(t("Workflow saved locally."));
              })
            }
          >
            <Save size={15} />
            {t("Save")}
          </button>
          <button
            className="button primary"
            disabled={busy || !graph.nodes.length}
            onClick={() =>
              void perform(async () => {
                const saved = await save();
                const plan = await api<Plan>(
                  "/automations/preview",
                  cleanWorkflow(saved),
                );
                setReview({ plan, workflow: saved });
              })
            }
          >
            <Play size={15} />
            {t("Preview & run")}
          </button>
        </div>
      </div>
      {(error || notice) && (
        <p
          className={error ? "error-inline" : "flow-notice"}
          role={error ? "alert" : "status"}
        >
          {error || notice}
        </p>
      )}
      <WorkflowToolbar
        workflowId={workflowId}
        focused={focused}
        setFocused={setFocused}
        flow={flow}
        runs={runs}
        tab={tab}
        setTab={setTab}
        busy={busy}
        fileInput={fileInput}
        refresh={refresh}
        load={load}
        arrange={arrange}
        perform={perform}
        exportDraft={exportDraft}
        importFile={importFile}
        openImport={() => {
          if (canReplace()) {
            setPackageFile(undefined);
            setSharing("import");
          }
        }}
        running={running}
      />
      {tab === "editor" ? (
        <>
          <div className="flow-step-picker">
            <Select
              aria-label={t("Select workflow step")}
              value={selected || ""}
              onValueChange={(value) => {
                setSelected(value || null);
                setPalette(false);
              }}
            >
              <option value="">{t("Select a step to edit")}</option>
              {graph.nodes.map((node, i) => (
                <option key={node.id} value={node.id}>
                  {i + 1}. {catalog[node.data.kind].title}
                </option>
              ))}
            </Select>
            <span>
              {graph.nodes.length}
              {t(" / 20 steps")}
            </span>
          </div>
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
                <p>{run.message}</p>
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
                  {t("Stop run")}
                </button>
              ) : (
                <button
                  className="text-button"
                  onClick={() => setTab("history")}
                >
                  {t("View results ")}
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <WorkflowHistory
          runs={runs}
          runId={runId}
          setTab={setTab}
          busy={busy}
          refresh={refresh}
          load={load}
          canReplace={canReplace}
          perform={perform}
          projects={projects}
          onOpenProject={onOpenProject}
        />
      )}
      <p className="flow-beta-note">
        {t(
          "Beta: manual runs, up to 20 steps, no loops. Completed changes and images and text files are kept if you stop a run.",
        )}
      </p>
      {templates && (
        <Modal
          title={t("Start with something useful")}
          onClose={() => setTemplates(false)}
        >
          <div className="workflow-templates">
            {(
              Object.keys(
                workflowTemplates,
              ) as (keyof typeof workflowTemplates)[]
            ).map((type) => (
              <button
                key={type}
                onClick={() => {
                  if (canReplace()) {
                    load(
                      template(
                        type,
                        projects.find((p) => p.id === projectId && !p.archived)
                          ?.id || projects.find((p) => !p.archived)?.id,
                        models.find((m) => m.kind === "model")?.id,
                        textModels[0]?.id,
                      ),
                    );
                    setTemplates(false);
                  }
                }}
              >
                <span className="template-icon">
                  <WorkflowIcon size={24} />
                </span>
                <strong>{workflowTemplates[type].name}</strong>
                <p>{workflowTemplates[type].description}</p>
                <span>
                  {workflowTemplates[type].path}
                  <ArrowRight size={16} />
                </span>
              </button>
            ))}
          </div>
        </Modal>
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
          workflow={workflow}
          workflowId={workflowId}
          onClose={() => {
            setSharing(null);
            setPackageFile(undefined);
          }}
          onImported={async (saved) => {
            load(saved);
            await refresh();
            setNotice(t("Workflow imported and saved locally."));
            onChanged();
          }}
        />
      )}
    </main>
  );
}
