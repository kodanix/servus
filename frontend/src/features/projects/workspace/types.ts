export type Dependency = { filename: string; url: string; sha256: string };
export type Recipe = {
  template: "python" | "node";
  engine: "auto" | "podman" | "docker";
  cpus: number;
  memory_mb: number;
  scratch_mb: number;
  timeout_seconds: number;
  dependencies: Dependency[];
};
export type WorkspaceFile = { path: string; bytes: number; sha256: string };
export type Workspace = {
  id: string;
  project_id: string;
  name: string;
  recipe: Recipe;
  assistant_enabled: boolean;
  status: string;
  message: string;
  image_digest: string | null;
  engine: string | null;
  folder: string;
  files: WorkspaceFile[];
  bytes?: number;
  job_id?: string;
};
export type WorkspaceRun = {
  id: string;
  created_at: string;
  argv: string[];
  status: string;
  exit_code?: number;
  stdout?: string;
  error?: string;
  timed_out?: boolean;
  output_limited?: boolean;
};
export type Capabilities = {
  engines: {
    kind: string;
    available: boolean;
    message?: string;
    version?: string;
  }[];
  storage: string;
  limits: string;
};
export const DEFAULT_RECIPE: Recipe = {
  template: "python",
  engine: "auto",
  cpus: 1,
  memory_mb: 512,
  scratch_mb: 64,
  timeout_seconds: 60,
  dependencies: [],
};
export const isWorking = (workspace: Workspace | undefined) =>
  !!workspace &&
  ["preparing", "running", "reconciling"].includes(workspace.status);
