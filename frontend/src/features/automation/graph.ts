import { MarkerType } from "@xyflow/react";
import { catalog } from "./catalog";
import type { Graph } from "./types";

export const active = (status: string) =>
  status === "running" || status === "queued";
export const edgeDefaults = {
  type: "smoothstep",
  markerEnd: { type: MarkerType.ArrowClosed, color: "#ff9b50" },
  style: { stroke: "#ff9b50", strokeWidth: 2 },
};
export function canConnectNodes(graph: Graph, source: string, target: string) {
  const from = graph.nodes.find((n) => n.id === source),
    to = graph.nodes.find((n) => n.id === target);
  if (
    !from ||
    !to ||
    source === target ||
    catalog[from.data.kind].output !== catalog[to.data.kind].input ||
    graph.edges.some((e) => e.source === source && e.target === target)
  )
    return false;
  const visit = [target],
    seen = new Set<string>();
  while (visit.length) {
    const current = visit.pop()!;
    if (current === source) return false;
    if (!seen.has(current)) {
      seen.add(current);
      visit.push(
        ...graph.edges.filter((e) => e.source === current).map((e) => e.target),
      );
    }
  }
  return graph.edges.length < 40;
}
