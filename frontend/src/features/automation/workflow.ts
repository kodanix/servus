import { catalog, defaults, template, templates } from "./catalog";
import { edgeDefaults } from "./graph";
import type { Graph, Workflow } from "./types";

export const draftKey = "servus.automation.draft";
/** An automation that the page should open next. */
export const OPEN_KEY = "servus.automation.edit";
/** `edited` marks drafts of versions that only keep real changes. */
type Draft = Workflow & { edited?: boolean };
/** Which project and model a step uses is filled in on opening, so it says nothing about changes. */
const CHOSEN = ["project_id", "model_id"];
/** Older versions kept a draft of every ready-made automation somebody only looked at. */
function onlyLookedAt(draft: Draft) {
  if (draft.edited || draft.id) return false;
  const steps = (w: Workflow) =>
    JSON.stringify(
      w.nodes.map((n) => [
        n.kind,
        Object.entries({ ...defaults(n.kind), ...n.config })
          .filter(([key]) => !CHOSEN.includes(key))
          .sort(),
      ]),
    );
  return Object.keys(templates).some(
    (type) => steps(template(type as keyof typeof templates)) === steps(draft),
  );
}
export function readDraft(): Workflow | null {
  try {
    const value = JSON.parse(
      localStorage.getItem(draftKey) || "null",
    ) as Draft | null;
    return (value?.schema_version === 1 || value?.schema_version === 2) &&
      Array.isArray(value.nodes) &&
      Array.isArray(value.edges) &&
      value.nodes.length <= 20 &&
      value.nodes.every((n) => n.kind in catalog && n.position && n.config) &&
      !onlyLookedAt(value)
      ? value
      : null;
  } catch {
    return null;
  }
}
export const graphOf = (w: Workflow): Graph => ({
  nodes: w.nodes.map((n) => ({
    id: n.id,
    type: "step",
    position: n.position,
    data: {
      kind: n.kind,
      version: n.version || 1,
      config: { ...defaults(n.kind), ...n.config },
    },
  })),
  edges: w.edges.map((e) => ({ ...e, ...edgeDefaults })),
});
export const cleanWorkflow = (w: Workflow) => ({
  name: w.name,
  schema_version: w.schema_version,
  dedicated_environment: w.dedicated_environment ?? false,
  nodes: w.nodes.map((n) => ({
    id: n.id,
    kind: n.kind,
    version: n.version || 1,
    position: { x: n.position.x, y: n.position.y },
    config: { ...defaults(n.kind), ...n.config },
  })),
  edges: w.edges.map(({ id, source, target, source_port, target_port }) => ({
    id,
    source,
    target,
    source_port: source_port || null,
    target_port: target_port || null,
  })),
});
