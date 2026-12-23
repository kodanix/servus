import {
  Bot,
  Copy,
  Ellipsis,
  FileText,
  Folders,
  Image,
  Plus,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  Workflow as WorkflowIcon,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { t } from "../../shared/i18n";
import { useAdvancedFeatures } from "../../shared/lib/advancedFeatures";
import { statusLabel } from "../../shared/lib/status";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { Menu } from "../../shared/ui/Menu";
import { PageHeader } from "../../shared/ui/PageHeader";
import { Tile } from "../../shared/ui/Tile";
import { templates } from "./catalog";
import type { Run, Workflow } from "./types";

type Template = keyof typeof templates;
const looks: Record<Template, [LucideIcon, string]> = {
  write: [FileText, "blue"],
  generate: [Image, "violet"],
  improve: [Sparkles, "orange"],
  organize: [Folders, "teal"],
  agent: [Bot, "rose"],
  code: [Terminal, "green"],
};

/** Ready-made automations to start from, and the ones a person already has. */
export function AutomationHome({
  workflows,
  runs,
  onTemplate,
  onBlank,
  onOpen,
  onCopy,
  onDelete,
  onImport,
  onAgents,
}: {
  workflows: Workflow[];
  runs: Run[];
  onTemplate: (type: Template) => void;
  onBlank: () => void;
  onOpen: (workflow: Workflow) => void;
  onCopy: (workflow: Workflow) => void;
  onDelete: (workflow: Workflow) => Promise<unknown>;
  onImport: () => void;
  onAgents: () => void;
}) {
  const advanced = useAdvancedFeatures();
  const [remove, setRemove] = useState<Workflow | null>(null);
  const offered = (Object.keys(looks) as Template[]).filter(
    (type) => advanced || (type !== "agent" && type !== "code"),
  );
  return (
    <>
      <PageHeader
        title={t("Automations")}
        description={t(
          "Put a few steps in a row. Servus does them one after the other.",
        )}
      >
        <div className="heading-actions">
          {advanced && (
            <button className="button secondary" onClick={onAgents}>
              <Bot size={16} />
              {t("Agents")}
            </button>
          )}
          <button className="button secondary" onClick={onImport}>
            <Upload size={16} />
            {t("Open a file")}
          </button>
        </div>
      </PageHeader>
      <section className="tile-grid" aria-label={t("New automation")}>
        {offered.map((type) => {
          const [Icon, tone] = looks[type];
          return (
            <Tile
              key={type}
              icon={<Icon />}
              tone={tone}
              title={templates[type].name}
              text={templates[type].description}
              onClick={() => onTemplate(type)}
            />
          );
        })}
        <Tile
          icon={<Plus />}
          tone="cyan"
          title={t("Start empty")}
          text={t("Add your own steps one by one.")}
          onClick={onBlank}
        />
      </section>
      {!!workflows.length && (
        <section className="flow-library">
          <h2>{t("Your automations")}</h2>
          <ul className="row-list">
            {workflows.map((workflow) => {
              const last = runs.find((run) => run.workflow_id === workflow.id);
              return (
                <li key={workflow.id}>
                  <button className="row-open" onClick={() => onOpen(workflow)}>
                    <span data-tone="blue">
                      <WorkflowIcon size={22} aria-hidden="true" />
                    </span>
                    <span>
                      <strong>{workflow.name}</strong>
                      <small>
                        {last
                          ? t("Last time: {status}", {
                              status: statusLabel(last.status),
                            })
                          : t("Not used yet")}
                      </small>
                    </span>
                  </button>
                  <Menu
                    className="icon-button"
                    label={t("Options for {name}", { name: workflow.name })}
                    items={[
                      {
                        label: t("Make a copy"),
                        icon: <Copy />,
                        onSelect: () => onCopy(workflow),
                      },
                      {
                        label: t("Delete"),
                        icon: <Trash2 />,
                        danger: true,
                        onSelect: () => setRemove(workflow),
                      },
                    ]}
                  >
                    <Ellipsis size={18} />
                  </Menu>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {remove && (
        <ConfirmDialog
          title={t("Delete “{name}”?", { name: remove.name })}
          action={t("Delete")}
          onClose={() => setRemove(null)}
          onConfirm={() => onDelete(remove)}
        >
          {t("Everything it already made stays.")}
        </ConfirmDialog>
      )}
    </>
  );
}
