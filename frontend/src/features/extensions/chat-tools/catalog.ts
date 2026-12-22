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
      id: "web",
      title: t("Web & browsing"),
      description: t(
        "Search public websites, browse pages, download files to a project and read screenshot text.",
      ),
      tools: [
        "web_search",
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
      description: t(
        "Look at, read, copy, move and zip files in folders you have shared. Nothing is deleted or overwritten.",
      ),
      tools: [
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
      description: t(
        "Find compatible models, import them and organize your local library.",
      ),
      tools: [
        "list_models",
        "search_models",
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
      description: t(
        "Set up projects, configure image generation and organize saved images. Deletion asks for confirmation.",
      ),
      tools: [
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
      description: t(
        "Build reusable workflows, inspect their environments, preview them and run them.",
      ),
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
      description: t(
        "Read and write files in an authorized workspace, run isolated code and propose edits for review.",
      ),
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
      description: t(
        "Search attached documents and save or run reusable tasks with their approved inputs.",
      ),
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
      description: t(
        "Prepare image datasets, edit captions and train supported LoRA models.",
      ),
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
      title: t("App & chat"),
      description: t(
        "Check hardware and storage, adjust this chat and follow or cancel running tasks.",
      ),
      tools: [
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
      title: t("MCP connections"),
      description: t(
        "Discover and use external tools allowed for the current model. Manage access in MCP connections.",
      ),
      tools: ["list_extension_tools", "call_extension_tool"],
    },
    { id: "other", title: t("Other tools"), description: "", tools: [] },
  ];
}

export function groupForTool(name: string, groups = toolGroups()) {
  return groups.find((group) => group.tools.includes(name))?.id || "other";
}
