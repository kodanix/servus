import type { Edge, Node } from "@xyflow/react";

export type Kind =
  | "models"
  | "filter"
  | "labels"
  | "groups"
  | "tag"
  | "collection"
  | "prompts"
  | "template"
  | "text"
  | "save_text"
  | "generate"
  | "favorites"
  | "agent"
  | "workspace";
export type Config = Record<
  string,
  | string
  | number
  | boolean
  | null
  | string[]
  | {
      kind: string;
      connection_id?: string;
      remote_model_id?: string;
      model_id?: string;
    }
>;
export type TextChoice = {
  id: string;
  name: string;
  execution?: string;
  provider_name?: string;
  context_window?: number;
  max_output_tokens?: number;
  model_ref?: {
    kind: string;
    connection_id?: string;
    remote_model_id?: string;
  };
};
export type StepData = {
  kind: Kind;
  config: Config;
  status?: string;
  version?: 1;
};
export type FlowNode = Node<StepData>;
export type Workflow = {
  id?: string;
  name: string;
  schema_version: 1 | 2;
  dedicated_environment?: boolean;
  environment_binding?: { project_id: string; workspace_id: string };
  nodes: {
    id: string;
    kind: Kind;
    version?: 1;
    config: Config;
    position: { x: number; y: number };
  }[];
  edges: {
    id: string;
    source: string;
    target: string;
    source_port?: string | null;
    target_port?: string | null;
  }[];
};
export type Plan = {
  model_count: number;
  image_count: number;
  text_count: number;
  file_count: number;
  note: string;
  steps: { id: string; title: string; count: number }[];
  groups: { name: string; count: number }[];
};
export type Run = {
  id: string;
  workflow_id: string;
  name: string;
  status: string;
  progress: number;
  message: string;
  created_at: string;
  project_id: string | null;
  folder: string;
  workflow: Workflow;
  output_ids: string[];
  model_ids: string[];
  text_results?: {
    node_id: string;
    path: string;
    content: string;
    model_id?: string;
    prompt?: string;
  }[];
  steps: { id: string; title: string; status: string; count?: number }[];
};
export type Graph = {
  nodes: FlowNode[];
  edges: (Edge & {
    source_port?: string | null;
    target_port?: string | null;
  })[];
};
