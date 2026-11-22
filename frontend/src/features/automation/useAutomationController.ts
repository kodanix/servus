import { t } from "../../shared/i18n";
import { useAsyncAction } from "../../shared/hooks/useAsyncAction";
import { active, canConnectNodes, edgeDefaults } from "./graph";

import { type ReactFlowInstance } from "@xyflow/react";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, errorMessage } from "../../shared/api/client";
import type { Model, Project } from "../../shared/api/types";

import { catalog, defaults, template } from "./catalog";
import type {
  FlowNode,
  Graph,
  Kind,
  Plan,
  Run,
  Workflow,
  TextChoice,
} from "./types";
import { cleanWorkflow, draftKey, graphOf, readDraft } from "./workflow";

export function useAutomationController({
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
  const { busy, error, setError, perform } = useAsyncAction({
    onStart: () => setNotice(""),
  });

  const initial = useRef(readDraft() || template("organize"));
  const [workflowId, setWorkflowId] = useState(initial.current.id);
  const [name, setName] = useState(initial.current.name);
  const [dedicatedEnvironment, setDedicatedEnvironment] = useState(
    initial.current.dedicated_environment ?? false,
  );
  const [graph, setGraph] = useState<Graph>(() => graphOf(initial.current));
  const [selected, setSelected] = useState<string | null>(null);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [textModels, setTextModels] = useState<TextChoice[]>([]);
  const [focused, setFocused] = useState(false);
  const flow = useRef<ReactFlowInstance<FlowNode> | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [runId, setRunId] = useState<string | null>(() =>
    localStorage.getItem("servus.open.automation"),
  );
  const [tab, setTab] = useState(() =>
    localStorage.getItem("servus.open.automation") ? "history" : "editor",
  );
  useEffect(() => {
    void Promise.all([
      api<TextChoice[]>("/text/models"),
      api<TextChoice[]>("/providers/models"),
    ])
      .then(([local, remote]) => setTextModels([...local, ...remote]))
      .catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(() => {
    localStorage.removeItem("servus.open.automation");
  }, []);
  const [palette, setPalette] = useState(false);
  const [templates, setTemplates] = useState(false);
  const [review, setReview] = useState<{
    plan: Plan;
    workflow: Workflow;
  } | null>(null);

  const [notice, setNotice] = useState("");
  const [canvasKey, setCanvasKey] = useState(0);
  const [savedHash, setSavedHash] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const [sharing, setSharing] = useState<"import" | "export" | null>(null);
  const [packageFile, setPackageFile] = useState<File | undefined>();
  const workflow: Workflow = {
    name,
    schema_version: initial.current.schema_version,
    dedicated_environment: dedicatedEnvironment,
    nodes: graph.nodes.map((n) => ({
      id: n.id,
      kind: n.data.kind,
      version: n.data.version || 1,
      position: n.position,
      config:
        n.data.kind === "tag"
          ? {
              ...n.data.config,
              labels: ((n.data.config.labels as string[]) || [])
                .map((s) => s.trim())
                .filter(Boolean),
            }
          : n.data.config,
    })),
    edges: graph.edges.map(
      ({ id, source, target, source_port, target_port }) => ({
        id,
        source,
        target,
        source_port: source_port as string | undefined,
        target_port: target_port as string | undefined,
      }),
    ),
  };
  const hash = JSON.stringify(cleanWorkflow(workflow));
  const dirty = hash !== savedHash;
  const run =
    runs.find((r) => r.id === runId) ||
    runs.find((r) => r.workflow_id === workflowId);
  const refresh = useCallback(async () => {
    const [saved, history] = await Promise.all([
      api<Workflow[]>("/automations"),
      api<Run[]>("/automations/runs"),
    ]);
    setWorkflows(saved);
    setRuns(history);
  }, []);
  useEffect(() => {
    let alive = true;
    const poll = () => {
      if (alive)
        void refresh().catch((e) => {
          if (alive) setError(errorMessage(e));
        });
    };
    poll();
    const timer = window.setInterval(poll, 1800);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [refresh]);
  useEffect(() => {
    try {
      localStorage.setItem(
        draftKey,
        JSON.stringify({ ...JSON.parse(hash), id: workflowId }),
      );
    } catch {
      setNotice(
        t(
          "Browser draft storage is full. Use Save to keep this workflow on disk.",
        ),
      );
    }
  }, [hash, workflowId]);
  useEffect(() => {
    const saved = workflows.find((w) => w.id === workflowId);
    setSavedHash(saved ? JSON.stringify(cleanWorkflow(saved)) : "");
  }, [workflows, workflowId]);
  function load(w: Workflow, copy = false) {
    initial.current = w;
    setWorkflowId(copy ? undefined : w.id);
    setName(copy ? `${w.name.slice(0, 73)} (copy)` : w.name);
    setDedicatedEnvironment(w.dedicated_environment ?? false);
    setGraph(graphOf(w));
    setSelected(null);
    setCanvasKey((k) => k + 1);
    setTab("editor");
    setError("");
    setNotice("");
    setRunId(null);
  }
  function canReplace() {
    return (
      !dirty ||
      window.confirm(
        t("Replace this draft? Save it first if you want to keep it."),
      )
    );
  }
  const canConnect = (source: string, target: string) =>
    canConnectNodes(graph, source, target);
  function connect(source: string, target: string) {
    if (canConnect(source, target))
      setGraph((g) => ({
        ...g,
        edges: [
          ...g.edges,
          { id: crypto.randomUUID(), source, target, ...edgeDefaults },
        ],
      }));
  }
  function addStep(kind: Kind) {
    if (graph.nodes.length >= 20) {
      setError(t("A beta workflow can contain up to 20 steps."));
      return;
    }
    const id = crypto.randomUUID();
    const anchor =
      graph.nodes.find((n) => n.id === selected) ||
      graph.nodes[graph.nodes.length - 1];
    const node = {
      id,
      type: "step",
      position: {
        x: (anchor?.position.x || 0) + 300,
        y: anchor?.position.y || 100,
      },
      data: {
        kind,
        config: defaults(
          kind,
          projects.find((p) => p.id === projectId && !p.archived)?.id ||
            projects.find((p) => !p.archived)?.id,
          models.find((m) => m.kind === "model")?.id,
          textModels[0]?.id,
        ),
      },
    };
    const link =
      anchor && catalog[anchor.data.kind].output === catalog[kind].input
        ? [
            {
              id: crypto.randomUUID(),
              source: anchor.id,
              target: id,
              ...edgeDefaults,
            },
          ]
        : [];
    setGraph((g) => ({
      nodes: [
        ...g.nodes.map((n) => ({ ...n, selected: false })),
        { ...node, selected: true },
      ],
      edges: [...g.edges, ...link],
    }));
    setSelected(id);
    setPalette(false);
    setCanvasKey((k) => k + 1);
  }
  function arrange() {
    // Longest incoming path forms a column; branches get their own row.
    const depth = new Map<string, number>();
    const level = (id: string, visited = new Set<string>()): number => {
      if (depth.has(id)) return depth.get(id)!;
      if (visited.has(id)) return 0;
      const next = new Set(visited).add(id);
      const parents = graph.edges.filter((e) => e.target === id);
      const value = parents.length
        ? 1 + Math.max(...parents.map((e) => level(e.source, next)))
        : 0;
      depth.set(id, value);
      return value;
    };
    const rows = new Map<number, number>();
    setGraph((g) => ({
      ...g,
      nodes: g.nodes.map((n) => {
        const column = level(n.id),
          row = rows.get(column) || 0;
        rows.set(column, row + 1);
        return { ...n, position: { x: 50 + column * 300, y: 90 + row * 220 } };
      }),
    }));
    setCanvasKey((k) => k + 1);
  }
  async function save(w = workflow) {
    const saved = await api<Workflow>(
      workflowId ? `/automations/${workflowId}` : "/automations",
      cleanWorkflow(w),
      workflowId ? "PUT" : "POST",
    );
    setWorkflowId(saved.id);
    setName(saved.name);
    initial.current = saved;
    setGraph(graphOf(saved));
    setDedicatedEnvironment(saved.dedicated_environment ?? false);
    setSavedHash(JSON.stringify(cleanWorkflow(saved)));
    onChanged();
    await refresh();
    return saved;
  }

  function exportDraft() {
    setSharing("export");
  }
  async function importFile(file: File) {
    if (!canReplace()) return;
    if (file.name.endsWith(".servusflow")) {
      setPackageFile(file);
      setSharing("import");
      return;
    }
    await perform(async () => {
      if (file.size > 2 * 1024 * 1024)
        throw new Error(t("Workflow JSON must be smaller than 2 MiB."));
      const value = JSON.parse(await file.text());
      if (value?.format === "servus-workflow") {
        setPackageFile(file);
        setSharing("import");
        return;
      }
      if (
        !value ||
        typeof value !== "object" ||
        !Array.isArray(value.nodes) ||
        !Array.isArray(value.edges)
      )
        throw new Error(t("Choose a Servus workflow JSON file."));
      const saved = await api<Workflow>("/automations", {
        name: value.name,
        schema_version: value.schema_version,
        dedicated_environment: value.dedicated_environment ?? true,
        nodes: value.nodes,
        edges: value.edges,
      });
      load(saved);
      await refresh();
      setNotice(t("Workflow imported and saved locally."));
    });
  }
  const selectedNode = graph.nodes.find((n) => n.id === selected);
  const running = run && active(run.status);
  const displayNodes = graph.nodes.map((n) => ({
    ...n,
    data: {
      ...n.data,
      status:
        run && JSON.stringify(cleanWorkflow(run.workflow)) === hash
          ? run.steps.find((s) => s.id === n.id)?.status
          : undefined,
    },
  }));
  return {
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
    sharing,
    setSharing,
    packageFile,
    setPackageFile,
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
    selectedNode,
    running,
    displayNodes,
    models,
    projects,
    projectId,
    onChanged,
    onNewProject,
    onOpenProject,
  };
}
export type AutomationPageController = ReturnType<
  typeof useAutomationController
>;
