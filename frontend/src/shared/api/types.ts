import type {
  JobResponse,
  ModelLabel as ModelLabelResponse,
  ModelResponse,
  OutputResponse,
  ProjectResponse,
} from "./generated";
export type Family = "sd" | "sdxl" | "flux";
export type Generation = {
  model_id: string;
  prompt: string;
  negative_prompt: string;
  aspect: "square" | "landscape" | "portrait";
  quality: "quick" | "balanced" | "best";
  count: number;
  seed: number | null;
  lora_id: string | null;
  lora_strength: number;
};
export type Project = Pick<
  ProjectResponse,
  "id" | "name" | "folder" | "created_at" | "updated_at" | "image_count"
> & {
  cover_id: string | null;
  draft: Partial<Generation>;
  archived?: boolean;
  favorite_ids?: string[];
  template_id?: ProjectResponse["template_id"];
  brief?: string;
};
export type ModelLabel = Pick<
  ModelLabelResponse,
  "name" | "category" | "source"
>;
export type Model = Pick<ModelResponse, "id" | "name" | "kind" | "path"> & {
  family: Family;
  license: string;
  repo: string | null;
  source: string;
  labels: ModelLabel[];
  base_model_id?: string;
  custom_labels?: string[];
  collections?: string[];
  auto_groups?: {
    id: string;
    name: string;
    dimension: string;
    reason: string;
  }[];
};
export type Output = Pick<
  OutputResponse,
  "id" | "project_id" | "filename" | "created_at"
> & {
  favorite: boolean;
  prompt: string;
  negative_prompt: string;
  model_name: string;
  seed: number | null;
  seconds: number | null;
  settings: {
    width: number | null;
    height: number | null;
    num_inference_steps: number | null;
    guidance_scale: number | null;
  };
  request: Partial<Generation> | null;
};
export type Job = Pick<
  JobResponse,
  "id" | "title" | "kind" | "status" | "progress" | "message" | "created_at"
> & {
  parent_job_id?: string | null;
  payload?: Record<string, unknown> | null;
  dismissed?: boolean;
  project_id: string | null;
  output_ids: string[];
};
export type System = {
  version: string;
  device: string;
  vram_gb: number | null;
  runtime_ready: boolean;
  projects_dir: string;
  data_dir: string;
  free_gb: number;
  token_available: boolean;
};
export type HubInfo = {
  labels: ModelLabel[];
  id: string;
  revision: string;
  license: string;
  pipeline: string | null;
  family: Family | null;
  supported: boolean;
  size_bytes: number;
  checkpoints: string[];
  selected_file: string | null;
  url: string;
  reason: string | null;
  file_sizes: Record<string, number>;
};
export type SearchModel = { id: string; downloads: number; license: string };

export const familyLabel = (family: string) =>
  ({ sd: "SD 1.x", sdxl: "SDXL", flux: "FLUX.1" })[family] || family;
export const imageUrl = (id: string) => `/api/images/${id}`;
export const isActive = (job: Job) =>
  job.status === "running" || job.status === "queued";
export const emptyGeneration: Generation = {
  model_id: "",
  prompt: "",
  negative_prompt: "",
  aspect: "square",
  quality: "balanced",
  count: 1,
  seed: null,
  lora_id: null,
  lora_strength: 0.8,
};
