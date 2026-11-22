import type { Job } from "../../../shared/api/types";
export type CatalogModel = {
  id: string;
  repo: string;
  name: string;
  task: string;
  task_label: string;
  tags: string[];
  license: string;
  languages: string | string[];
  revision: string | null;
  refreshed_at: string;
  updated_at: string;
  downloads: number;
  likes: number;
  parameters: number | null;
  download_bytes: number | null;
  weight_bytes: number | null;
  repository_bytes: number | null;
  size_kind: string;
  files: { name: string; bytes: number | null; selected: boolean }[];
  gated: boolean;
  runner: string | null;
  selection_required?: boolean;
  family: string | null;
  support: string;
  formats: string[];
  source_url: string;
  installed_id?: string;
  download_job?: Job;
  evaluations: {
    key: string;
    name: string;
    dataset: string;
    value: number;
    source: string;
    verified: boolean;
  }[];
  fit: {
    status: string;
    recommended: boolean;
    reason: string;
    estimated_bytes: number | null;
  };
};
export type CatalogData = {
  items: CatalogModel[];
  tasks: Record<string, string>;
  preferences: { auto_refresh: boolean };
  state: {
    last_success?: string;
    attempted_at?: string;
    errors?: { repo: string; message: string }[];
  };
  jobs: Job[];
};
