import { t } from "../../../shared/i18n";
import { StepNode } from "../StepNode";
import { edgeDefaults } from "../graph";
import {
  Background,
  Controls,
  ReactFlow,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
} from "@xyflow/react";
import { Plus, X } from "lucide-react";
import { Inspector } from "../Inspector";
import { catalog } from "../catalog";
import type { FlowNode, Kind } from "../types";
import type { AutomationPageController } from "../useAutomationController";

const nodeTypes = { step: StepNode };
type Props = Pick<
  AutomationPageController,
  | "graph"
  | "setGraph"
  | "selected"
  | "setSelected"
  | "textModels"
  | "flow"
  | "palette"
  | "setPalette"
  | "canvasKey"
  | "canConnect"
  | "connect"
  | "addStep"
  | "selectedNode"
  | "displayNodes"
  | "models"
  | "projects"
  | "onNewProject"
>;
export function WorkflowCanvas({
  graph,
  setGraph,
  selected,
  setSelected,
  textModels,
  flow,
  palette,
  setPalette,
  canvasKey,
  canConnect,
  connect,
  addStep,
  selectedNode,
  displayNodes,
  models,
  projects,
  onNewProject,
}: Props) {
  return (
    <>
      <div className="flow-workspace">
        <div className="flow-canvas" aria-label={t("Workflow canvas")}>
          <div className="flow-canvas-tools">
            <button
              className="button secondary"
              onClick={() => setPalette(!palette)}
              aria-expanded={palette}
            >
              <Plus size={16} />
              {t("Add step")}
            </button>
            <span>
              {graph.nodes.length}
              {t(" steps · ")}
              {graph.edges.length}
              {t(" connections")}
            </span>
          </div>
          {palette && (
            <div className="step-palette">
              <div className="inspector-heading">
                <span className="eyebrow">{t("CHOOSE A STEP")}</span>
                <button
                  className="icon-button"
                  aria-label={t("Close step picker")}
                  onClick={() => setPalette(false)}
                >
                  <X size={15} />
                </button>
              </div>
              {(Object.keys(catalog) as Kind[]).map((kind) => {
                const item = catalog[kind];
                const Icon = item.icon;
                return (
                  <button
                    key={kind}
                    disabled={
                      !item.input &&
                      graph.nodes.some((n) => !catalog[n.data.kind].input)
                    }
                    onClick={() => addStep(kind)}
                  >
                    <Icon size={18} />
                    <span>
                      <strong>{item.title}</strong>
                      <small>
                        {item.input
                          ? t("{value0} → {value1}", {
                              value0: item.input,
                              value1: item.output,
                            })
                          : t("Starting point")}
                      </small>
                    </span>
                    <Plus size={14} />
                  </button>
                );
              })}
            </div>
          )}
          <ReactFlow<FlowNode>
            key={canvasKey}
            onInit={(instance) => {
              flow.current = instance;
            }}
            nodes={displayNodes}
            edges={graph.edges}
            nodeTypes={nodeTypes}
            defaultEdgeOptions={edgeDefaults}
            colorMode="dark"
            fitView
            fitViewOptions={{ padding: 0.16 }}
            minZoom={0.2}
            maxZoom={1.5}
            onNodesChange={(changes) =>
              setGraph((g) => {
                const nodes = applyNodeChanges(changes, g.nodes);
                return {
                  nodes,
                  edges: g.edges.filter(
                    (e) =>
                      nodes.some((n) => n.id === e.source) &&
                      nodes.some((n) => n.id === e.target),
                  ),
                };
              })
            }
            onEdgesChange={(changes) =>
              setGraph((g) => ({
                ...g,
                edges: applyEdgeChanges(changes, g.edges),
              }))
            }
            onNodeClick={(_, n) => {
              setSelected(n.id);
              setPalette(false);
            }}
            onPaneClick={() => {
              setSelected(null);
              setPalette(false);
            }}
            onConnect={(c: Connection) => connect(c.source, c.target)}
            isValidConnection={(c) => canConnect(c.source, c.target)}
            deleteKeyCode={["Backspace", "Delete"]}
            aria-label={t("Automation workflow editor")}
          >
            <Background color="var(--line)" gap={22} size={1.4} />
            <Controls showInteractive={false} />
          </ReactFlow>
          <div className="flow-canvas-hint">
            {t(
              "Drag steps to arrange · Connect the dots · Select an arrow to delete it",
            )}
          </div>
        </div>
        <Inspector
          key={selected || "empty"}
          node={selectedNode}
          nodes={graph.nodes}
          edges={graph.edges}
          models={models}
          textModels={textModels}
          projects={projects}
          onConfig={(config) =>
            setGraph((g) => ({
              ...g,
              nodes: g.nodes.map((n) =>
                n.id === selected ? { ...n, data: { ...n.data, config } } : n,
              ),
            }))
          }
          onRemove={() => {
            setGraph((g) => ({
              nodes: g.nodes.filter((n) => n.id !== selected),
              edges: g.edges.filter(
                (e) => e.source !== selected && e.target !== selected,
              ),
            }));
            setSelected(null);
          }}
          onConnect={connect}
          onDisconnect={(id) =>
            setGraph((g) => ({
              ...g,
              edges: g.edges.filter((e) => e.id !== id),
            }))
          }
          canConnect={canConnect}
          onNewProject={onNewProject}
        />
      </div>
    </>
  );
}
