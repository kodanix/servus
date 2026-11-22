export type TaskKind =
  | "writing"
  | "translation"
  | "document_answer"
  | "document_compare"
  | "notes"
  | "proposal"
  | "table_review"
  | "receipt_review"
  | "recurring_report"
  | "workflow";
export type TaskTemplate = {
  id: TaskKind;
  name: string;
  description: string;
  input_label: string;
  requires_model: boolean;
  requires_documents: boolean;
  instructions: string;
};
export type TaskSchedule = {
  enabled: boolean;
  mode: "interval" | "daily" | "watch";
  interval_minutes: number;
  local_time: string;
  timezone: string;
};
export type TaskInput = {
  kind: "folder" | "imap" | "repository" | "mcp";
  source_id: string;
  query: string;
  max_items: number;
};
export type TaskDefinition = {
  name: string;
  project_id: string;
  kind: TaskKind;
  model_id: string | null;
  model_ref: Record<string, string> | null;
  instructions: string;
  input_text: string;
  document_ids: string[];
  input_sources: TaskInput[];
  workflow_id: string | null;
  settings: Record<string, string | number | boolean | null>;
  schedule: TaskSchedule;
  pinned: boolean;
  enabled: boolean;
};
export type SavedTask = TaskDefinition & {
  id: string;
  updated_at: string;
  next_due_at?: string | null;
  last_run_at?: string;
  last_schedule_error?: string | null;
};
export type TaskSource = {
  citation?: string;
  document_id?: string;
  name?: string;
  locator?: string;
  text?: string;
  source_url?: string;
};
export type TaskRun = {
  id: string;
  task_id: string;
  project_id: string;
  name: string;
  status: string;
  created_at: string;
  finished_at?: string;
  job_id: string;
  message?: string;
  progress?: number;
  sources: TaskSource[];
  snapshot?: { definition: TaskDefinition };
  result?: { text: string; automation_run_id?: string };
  automation_run_id?: string;
  result_preview?: string;
  source_count?: number;
};
export type InputGrant = {
  id: string;
  kind: string;
  name: string;
  path: string;
  enabled: boolean;
  project_id: string;
};
export type TaskDocument = {
  id: string;
  name: string;
  status: string;
  chunk_count: number;
};
export type TaskModel = {
  id: string;
  name: string;
  execution?: string;
  provider_name?: string;
};
export type TaskMcpTool = {
  source_id: string;
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
};
export type TaskNavigation = (page: string, identity?: string) => void;

export const blankTask = (
  projectId = "",
  kind: TaskKind = "writing",
): TaskDefinition => ({
  name: "",
  project_id: projectId,
  kind,
  model_id: null,
  model_ref: null,
  instructions: "",
  input_text: "",
  document_ids: [],
  input_sources: [],
  workflow_id: null,
  settings: {
    context_mode: "auto",
    context_window: 8192,
    max_tokens: 2048,
    temperature: 0.2,
  },
  schedule: {
    enabled: false,
    mode: "interval",
    interval_minutes: 60,
    local_time: "09:00",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  },
  pinned: false,
  enabled: true,
});

export function taskDefinition(task: SavedTask): TaskDefinition {
  const values = blankTask();
  return Object.fromEntries(
    Object.keys(values).map((key) => [key, task[key as keyof TaskDefinition]]),
  ) as TaskDefinition;
}
