import { t } from "../../../shared/i18n";

export type ChatTool = {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  mutates: boolean;
  network: boolean;
};

export function toolGroups() {
  return [
    {
      id: "files",
      title: t("Documents and numbers"),
      tools: [
        "read_file",
        "create_spreadsheet",
        "edit_spreadsheet",
        "create_document",
        "create_presentation",
        "create_speech",
        "calculate",
      ],
    },
    {
      id: "web",
      title: t("Web & browsing"),
      tools: [
        "web_search",
        "weather",
        "web_read",
        "download_file",
        "browser_open",
        "browser_read",
        "browser_action",
        "browser_screenshot",
        "browser_close",
        "read_screenshot",
      ],
    },
    {
      id: "folders",
      title: t("Folders on this computer"),
      tools: [
        "computer_files",
        "list_shared_folders",
        "request_folder_access",
        "folder_list",
        "folder_read_text",
        "folder_write_text",
        "folder_create",
        "folder_copy",
        "folder_move",
        "folder_zip",
      ],
    },
    {
      id: "models",
      title: t("Models"),
      tools: [
        "list_models",
        "search_models",
        "download_model",
        "inspect_model",
        "import_model",
        "import_local_model",
        "organize_model",
        "refresh_model_labels",
      ],
    },
    {
      id: "projects",
      title: t("Projects & images"),
      tools: [
        "make_project",
        "create_image",
        "list_projects",
        "setup_image_project",
        "create_project",
        "update_project",
        "configure_project",
        "generate_images",
        "list_outputs",
        "favorite_output",
        "request_project_deletion",
      ],
    },
    {
      id: "workflows",
      title: t("Automation"),
      tools: [
        "automation_blocks",
        "workflow_environment",
        "open_workflow_workspace",
        "list_workflows",
        "create_image_workflow",
        "save_workflow",
        "preview_workflow",
        "run_workflow",
        "archive_workflow",
      ],
    },
    {
      id: "code",
      title: t("Code workspace"),
      tools: [
        "workspace_configure",
        "workspace_prepare",
        "workspace_files",
        "workspace_read_file",
        "workspace_write_file",
        "workspace_run",
        "workspace_stop",
        "search_repository",
        "propose_repository_patch",
      ],
    },
    {
      id: "tasks",
      title: t("Tasks & documents"),
      tools: [
        "search_project_documents",
        "list_saved_tasks",
        "save_task",
        "run_saved_task",
        "read_task_result",
      ],
    },
    {
      id: "training",
      title: t("Training"),
      tools: [
        "list_datasets",
        "import_dataset",
        "update_captions",
        "start_training",
        "list_training_runs",
        "get_training_run",
      ],
    },
    {
      id: "app",
      title: t("Servus itself"),
      tools: [
        "servus_help",
        "remember",
        "list_library",
        "workspace_info",
        "workspace_insights",
        "configure_this_chat",
        "list_jobs",
        "get_job",
        "cancel_job",
      ],
    },
    {
      id: "mcp",
      title: t("Connected programs"),
      tools: ["list_extension_tools", "call_extension_tool"],
    },
    { id: "other", title: t("Other tools"), tools: [] },
  ];
}

export function groupForTool(name: string, groups = toolGroups()) {
  return groups.find((group) => group.tools.includes(name))?.id || "other";
}
