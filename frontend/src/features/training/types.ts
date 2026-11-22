export type DatasetImage = {
  id: string;
  filename: string;
  original_name: string;
  width: number;
  height: number;
  caption: string;
};
export type Dataset = {
  id: string;
  name: string;
  project_id: string;
  folder: string;
  items: DatasetImage[];
  rejected: { name: string; reason: string }[];
};
export type TrainingConfig = {
  project_id: string;
  model_id: string;
  dataset_id: string;
  name: string;
  steps: number;
  resolution: number;
  rank: number;
  learning_rate: number;
  gradient_accumulation: number;
  seed: number;
  save_every: number;
};
export type TrainingRun = {
  id: string;
  name: string;
  project_id: string;
  model_id: string;
  model_name: string;
  dataset_name: string;
  image_count: number;
  status: "queued" | "running" | "completed" | "cancelled" | "failed";
  phase: string;
  step: number;
  loss: number | null;
  message: string;
  config: TrainingConfig;
  history: { step: number; loss: number }[];
  created_at: string;
  folder: string;
  trained_model_id?: string;
  checkpoint_path?: string;
  checkpoint_step?: number;
  elapsed_seconds?: number;
  eta_seconds?: number;
  job_id?: string;
};
export type TrainingCapabilities = {
  ready: boolean;
  reason: string | null;
  device?: string;
  vram_gb?: number;
};
export const datasetImageUrl = (datasetId: string, itemId: string) =>
  `/api/training/datasets/${datasetId}/images/${itemId}`;
export const trainingActive = (run: TrainingRun) =>
  run.status === "running" || run.status === "queued";
export const defaultTraining: TrainingConfig = {
  project_id: "",
  model_id: "",
  dataset_id: "",
  name: "",
  steps: 500,
  resolution: 512,
  rank: 8,
  learning_rate: 0.0001,
  gradient_accumulation: 1,
  seed: 42,
  save_every: 100,
};
