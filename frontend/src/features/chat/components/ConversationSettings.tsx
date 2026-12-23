import { SharedFolderList } from "../../folders/SharedFolders";
import { useAdvancedFeatures } from "../../../shared/lib/advancedFeatures";
import { t } from "../../../shared/i18n";
import {
  Archive,
  Box,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  RotateCcw,
  Settings2,
  Trash2,
} from "lucide-react";
import { useId, useState } from "react";
import { AssistantRunSettings } from "./AssistantRunSettings";
import { Modal } from "../../../shared/ui/Modal";
import { HardwareHints } from "../../insights/HardwareHints";
import { Plug } from "lucide-react";
import { SettingsForm } from "../ChatDialogs";
import { chatApi } from "../api";
import type { ChatController } from "../useChatController";
import { ChatWorkspacePanel } from "./ChatWorkspacePanel";
import { ChatWebPanel } from "./ChatWebPanel";
import { PerformanceProfiles } from "../../workspace/PerformanceProfiles";

const sections = [
  { id: "conversation", label: t("Conversation") },
  { id: "tools", label: t("Tools & workspace") },
  { id: "model", label: t("Model & memory") },
] as const;
type Section = (typeof sections)[number]["id"];
type Props = Pick<
  ChatController,
  | "chat"
  | "models"
  | "modelId"
  | "busy"
  | "loading"
  | "reply"
  | "error"
  | "setDialog"
  | "perform"
  | "saveChat"
  | "chooseChat"
  | "refresh"
  | "onNavigate"
>;

export function ConversationSettings({
  chat,
  models,
  modelId,
  busy,
  loading,
  reply,
  error,
  setDialog,
  perform,
  saveChat,
  chooseChat,
  refresh,
  onNavigate,
}: Props) {
  const advanced = useAdvancedFeatures();
  const [section, setSection] = useState<Section>(
    chat || !advanced ? "conversation" : "tools",
  );
  const [saving, setSaving] = useState(false);
  const id = useId();
  const locked = busy || saving;
  const model = models.find((item) => item.id === modelId);
  const close = () => {
    if (!locked) setDialog(null);
  };
  const navigate: typeof onNavigate = (target) => {
    setDialog(null);
    onNavigate(target);
  };
  return (
    <Modal title={t("Chat settings")} onClose={close}>
      {advanced && (
        <div
          className="chat-settings-tabs"
          role="tablist"
          aria-label={t("Chat settings sections")}
        >
          {sections.map((item) => (
            <button
              key={item.id}
              role="tab"
              id={`${id}-${item.id}-tab`}
              aria-controls={`${id}-${item.id}-panel`}
              aria-selected={section === item.id}
              tabIndex={section === item.id ? 0 : -1}
              disabled={locked || (!chat && item.id === "conversation")}
              onClick={() => setSection(item.id)}
              onKeyDown={(event) => {
                if (
                  !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                    event.key,
                  )
                )
                  return;
                event.preventDefault();
                const tabs = Array.from(
                  event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>(
                    "button:not(:disabled)",
                  ),
                );
                const current = tabs.indexOf(event.currentTarget);
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? tabs.length - 1
                      : (current +
                          (event.key === "ArrowRight" ? 1 : -1) +
                          tabs.length) %
                        tabs.length;
                tabs[next].focus();
                tabs[next].click();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      <section
        id={`${id}-conversation-panel`}
        aria-labelledby={`${id}-conversation-tab`}
        role="tabpanel"
        hidden={section !== "conversation"}
      >
        {chat && (
          <>
            <SettingsForm
              chat={chat}
              model={model}
              simple={!advanced}
              disabled={!!reply}
              onClose={close}
              onSave={async (patch) => {
                setSaving(true);
                try {
                  await saveChat(patch);
                } finally {
                  setSaving(false);
                }
              }}
            />
            <div
              className="chat-settings-actions"
              aria-label={t("Conversation actions")}
            >
              <a
                className="button secondary"
                href={`/api/text/chats/${chat.id}/export`}
              >
                <Download size={15} />
                {t("Export chat")}
              </a>
              <button
                className="button secondary"
                disabled={locked || !!reply}
                onClick={() =>
                  void perform(async () => {
                    const result = await chatApi.request(
                      `/text/chats/${chat.id}/copy`,
                      {},
                    );
                    chooseChat(result.id);
                    await refresh();
                    setDialog(null);
                  })
                }
              >
                <Copy size={15} />
                {t("Duplicate conversation")}
              </button>
              <button
                className="button secondary"
                disabled={locked || !!reply}
                onClick={() =>
                  void perform(async () => {
                    await saveChat({ archived: !chat.archived });
                    if (!chat.archived) chooseChat(null);
                    setDialog(null);
                  })
                }
              >
                {chat.archived ? (
                  <RotateCcw size={15} />
                ) : (
                  <Archive size={15} />
                )}
                {chat.archived ? t("Restore chat") : t("Archive chat")}
              </button>
              <button
                className="button danger"
                disabled={locked || !!reply}
                onClick={() => setDialog("delete")}
              >
                <Trash2 size={15} />
                {t(" Delete chat")}
              </button>
            </div>
          </>
        )}
        {!chat && !advanced && (
          <p className="field-hint">
            {t("Write your first message. Then you can change this chat here.")}
          </p>
        )}
      </section>
      <section
        className="chat-settings-section"
        id={`${id}-tools-panel`}
        aria-labelledby={`${id}-tools-tab`}
        role="tabpanel"
        hidden={section !== "tools"}
      >
        <button
          className="secondary assistant-connect"
          onClick={() => setDialog("connections")}
        >
          <Plug size={15} />
          {t("Tools & connections")}
        </button>
        {chat && (
          <ChatWebPanel
            chat={chat}
            disabled={locked || loading || !!reply || !!chat.archived}
            onProject={(web_project_id) => saveChat({ web_project_id })}
          />
        )}
        <h3>{t("Folders on this computer")}</h3>
        <SharedFolderList disabled={locked || loading} />
        {chat && (
          <AssistantRunSettings
            key={chat.id}
            chat={chat}
            disabled={locked || loading || !!reply || !!chat.archived}
            onSave={saveChat}
          />
        )}
        {chat && (
          <ChatWorkspacePanel
            chat={chat}
            disabled={locked || loading || !!reply || !!chat.archived}
            onChange={(workspace_id) =>
              perform(() => saveChat({ workspace_id }))
            }
            onSetup={() => navigate("projects")}
          />
        )}
        <button
          className="button secondary"
          onClick={() => navigate("extensions")}
        >
          <ExternalLink size={15} />
          {t("Model skills & tools")}
        </button>
      </section>
      <section
        className="chat-settings-section"
        id={`${id}-model-panel`}
        aria-labelledby={`${id}-model-tab`}
        role="tabpanel"
        hidden={section !== "model"}
      >
        <p className="field-hint">
          {t("Selected model:")}{" "}
          <strong>
            {model?.name || t("Choose a model in the message box")}
          </strong>
        </p>
        <div className="chat-settings-actions">
          <button
            className="button secondary"
            disabled={locked || !!reply}
            onClick={() => setDialog("profiles")}
          >
            <Settings2 size={15} />
            {t("Model profiles")}
          </button>
          <button
            className="button secondary"
            onClick={() => setDialog("models")}
          >
            <Box size={15} />
            {t("Text models")}
          </button>
          <button
            className="button secondary"
            onClick={() => {
              localStorage.setItem("servus.models.section", "providers");
              navigate("models");
            }}
          >
            <Cloud size={15} />
            {t("API providers")}
          </button>
        </div>
        {section === "model" && (
          <>
            <p className="field-hint">
              {t(
                "Context is the model's working memory: instructions, messages, screenshots read as text, tool results and space for its next reply. Your saved chat is kept when its working context is compacted.",
              )}
            </p>
            {chat && model?.execution !== "provider" && (
              <PerformanceProfiles
                modelId={modelId}
                chatId={chat.id}
                disabled={!!reply || locked}
                onApplied={() => void refresh()}
              />
            )}
            {chat && (
              <SettingsForm
                chat={chat}
                model={model}
                contextOnly
                disabled={!!reply}
                onClose={close}
                onSave={async (patch) => {
                  setSaving(true);
                  try {
                    await saveChat(patch);
                  } finally {
                    setSaving(false);
                  }
                }}
              />
            )}
            {!model?.execution && (
              <HardwareHints modelId={modelId} kind="text" />
            )}
          </>
        )}
        <button className="text-button" onClick={() => navigate("insights")}>
          {t("Computer performance")}
          <ExternalLink size={14} />
        </button>
      </section>
    </Modal>
  );
}
