import type { LiveHardware } from "../../shared/api/hardware";

export type StorageRow = {
  id: string;
  name: string;
  path: string;
  category: string;
  size_bytes: number;
  disk_bytes: number;
  shared_bytes: number;
  file_count: number;
  missing: boolean;
  width?: number;
  height?: number;
  project_name?: string;
};
export type Snapshot = {
  scanned_at: string;
  include_app: boolean;
  allocation_estimated_files: number;
  size_bytes: number;
  disk_bytes: number;
  file_count: number;
  scope: string;
  warnings: string[];
  categories: {
    name: string;
    size_bytes: number;
    disk_bytes: number;
    file_count: number;
  }[];
  rows: StorageRow[];
};
export type ScanState = {
  status: string;
  files_scanned: number;
  snapshot: Snapshot | null;
  error?: string;
};
export type Usage = {
  images: number;
  chats: number;
  replies: number;
  input_tokens: number;
  output_tokens: number;
  measured_replies: number;
  jobs: Record<string, number>;
  training_runs: number;
  workflow_runs: number;
  daily: { date: string; images: number; replies: number; tokens: number }[];
  models: {
    id: string;
    name: string;
    images: number;
    replies: number;
    output_tokens: number;
    seconds: number;
  }[];
  dimensions: { name: string; count: number }[];
  note: string;
};
export type Live = LiveHardware;
export type Hardware = Live & {
  cpu_name: string;
  cores: number;
  threads: number;
  platform: string;
  score: number | null;
  benchmark: import("./HardwareBenchmark").ComputeResult | null;
  score_label: string;
  method: string;
  parts: Record<string, number>;
  starter: {
    repo: string;
    revision: string;
    size_gb: number;
    context: number;
    source: string;
  };
  profiles: { name: string; fit: string; settings: string; note: string }[];
  warnings_enabled: boolean;
};
