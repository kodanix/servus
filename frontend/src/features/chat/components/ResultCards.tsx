import {
  Boxes,
  Download,
  MessageCircle,
  Palette,
  Workflow,
} from "lucide-react";
import { useState } from "react";
import { imageUrl } from "../../../shared/api/types";
import { t } from "../../../shared/i18n";
import { friendlyModelName } from "../../../shared/lib/modelNames";
import { Modal } from "../../../shared/ui/Modal";
import type { FileRecord } from "../../files/api";
import { FileCard } from "../../files/FileCard";
import type { WorkspaceTarget } from "../AssistantTools";
import type { ToolAction } from "../types";
import { WebResult } from "./WebResult";

type Values = Record<string, unknown>;
const record = (value: unknown): Values =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Values)
    : {};
const text = (value: unknown) => (typeof value === "string" ? value : "");
/** Long tools answer through a job; its result is what counts. */
const resultOf = (action: ToolAction) => {
  const value = record(action.result);
  return "result" in record(value.job)
    ? record(record(value.job).result)
    : value;
};

/** What came out of an answer, ready to use: files, pictures, models, sources, projects. */
export function ResultCards({
  actions,
  onNavigate,
  onUseModel,
}: {
  actions: ToolAction[];
  onNavigate: (target: WorkspaceTarget) => void;
  onUseModel?: (id: string) => void;
}) {
  const finished = actions.filter((action) => action.status === "completed");
  // Editing a table three times still leaves one file: only its newest state is shown.
  const files = new Map<string, FileRecord>();
  for (const action of finished) {
    const file = record(resultOf(action).file);
    if (text(file.id) && text(file.kind))
      files.set(text(file.id), file as FileRecord);
  }
  return (
    <>
      {[...files.values()].map((file) => (
        <FileCard key={file.id} file={file} />
      ))}
      {finished.map((action) => {
        const result = resultOf(action);
        if (Array.isArray(result.images))
          return (
            <MadePictures
              key={action.id}
              ids={result.images.filter((id) => typeof id === "string")}
              prompt={text(action.arguments.prompt)}
              onOpen={() => onNavigate("files")}
            />
          );
        if (action.tool === "download_model" && text(result.id))
          return (
            <ActionCard
              key={action.id}
              icon={<Boxes size={24} />}
              title={friendlyModelName(text(result.name))}
              text={t("Downloaded and ready")}
              action={
                action.arguments.kind === "image"
                  ? t("Make pictures with it")
                  : t("Chat with it")
              }
              actionIcon={<MessageCircle size={16} />}
              onAction={() =>
                action.arguments.kind === "image"
                  ? onNavigate("projects")
                  : onUseModel?.(text(result.id))
              }
            />
          );
        if (
          ["make_project", "create_project", "setup_image_project"].includes(
            action.tool,
          )
        ) {
          const project = record(result.project ?? result);
          return text(project.id) && text(project.name) ? (
            <ActionCard
              key={action.id}
              icon={<Palette size={24} />}
              title={text(project.name)}
              text={
                result.ready
                  ? t("Ready. Just write what you want to see.")
                  : t("New project")
              }
              action={t("Open project")}
              onAction={() => onNavigate(`project:${text(project.id)}`)}
            />
          ) : null;
        }
        const workflow = record(result.workflow);
        if (Array.isArray(workflow.nodes) && Array.isArray(workflow.edges))
          return (
            <ActionCard
              key={action.id}
              icon={<Workflow size={24} />}
              title={text(workflow.name) || t("Automation")}
              text={t("Saved automation")}
              action={t("Open automation")}
              onAction={() => {
                // Changes to another automation that were never saved.
                if (
                  localStorage.getItem("servus.automation.draft") &&
                  !window.confirm(t("Leave without saving your changes?"))
                )
                  return;
                localStorage.setItem(
                  "servus.automation.draft",
                  JSON.stringify(workflow),
                );
                localStorage.setItem("servus.automation.edit", "1");
                onNavigate("automation");
              }}
            />
          );
        return <WebResult key={action.id} value={action.result} />;
      })}
    </>
  );
}

function ActionCard({
  icon,
  title,
  text: note,
  action,
  actionIcon,
  onAction,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  action: string;
  actionIcon?: React.ReactNode;
  onAction: () => void;
}) {
  return (
    <div className="result-card">
      <span className="result-card-icon" aria-hidden="true">
        {icon}
      </span>
      <span>
        <strong>{title}</strong>
        <small>{note}</small>
      </span>
      <button className="button primary small" onClick={onAction}>
        {actionIcon}
        {action}
      </button>
    </div>
  );
}

function MadePictures({
  ids,
  prompt,
  onOpen,
}: {
  ids: string[];
  prompt: string;
  onOpen: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="made-pictures" data-count={Math.min(ids.length, 4)}>
      {ids.map((id) => (
        <button key={id} onClick={() => setOpen(id)} title={t("Look closer")}>
          <img src={imageUrl(id)} alt={prompt || t("Picture")} loading="lazy" />
        </button>
      ))}
      {open && (
        <Modal
          wide
          title={t("Picture")}
          className="file-preview"
          onClose={() => setOpen(null)}
        >
          <div className="file-preview-body">
            <img src={imageUrl(open)} alt={prompt} />
          </div>
          <div className="file-preview-footer">
            <button className="button secondary" onClick={onOpen}>
              {t("All pictures")}
            </button>
            <a
              className="button primary"
              href={`${imageUrl(open)}?download=true`}
              download
            >
              <Download size={16} />
              {t("Save a copy")}
            </a>
          </div>
        </Modal>
      )}
    </div>
  );
}
