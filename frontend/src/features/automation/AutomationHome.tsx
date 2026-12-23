import {
  Bot,
  Copy,
  Ellipsis,
  FileText,
  Folders,
  Image,
  Pencil,
  Plus,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  Workflow as WorkflowIcon,
  X,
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
import type { UnfinishedImport } from "./packages/useUnfinishedImports";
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
  draft,
  onDraft,
  onDiscard,
  imports,
  onContinue,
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
  /** Name of the automation that was changed and not saved. */
  draft: string | null;
  onDraft: () => void;
  onDiscard: () => void;
  imports: UnfinishedImport[] | null;
  onContinue: (id: string) => void;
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
      {(draft !== null || !!imports?.length) && (
        <section className="flow-library">
          <h2>{t("Not finished yet")}</h2>
          <ul className="row-list">
            {draft !== null && (
              <li>
                <button className="row-open" onClick={onDraft}>
                  <span data-tone="orange">
                    <Pencil size={22} aria-hidden="true" />
                  </span>
                  <span>
                    <strong>{draft || t("Untitled")}</strong>
                    <small>{t("Continue where you stopped")}</small>
                  </span>
                </button>
                <button
                  className="icon-button"
                  aria-label={t("Throw away “{name}”", {
                    name: draft || t("Untitled"),
                  })}
                  title={t("Throw away")}
                  onClick={onDiscard}
                >
                  <X size={18} />
                </button>
              </li>
            )}
            {imports?.map((item) => (
              <li key={item.id}>
                <button
                  className="row-open"
                  onClick={() => onContinue(item.id)}
                >
                  <span data-tone="violet">
                    <Upload size={22} aria-hidden="true" />
                  </span>
                  <span>
                    <strong>{item.name}</strong>
                    <small>{t("Continue setup")}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="flow-library" aria-label={t("New automation")}>
        {(draft !== null || !!imports?.length || !!workflows.length) && (
          <h2>{t("Start a new one")}</h2>
        )}
        <div className="tile-grid">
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
        </div>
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
