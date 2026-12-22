import { t } from "../../../shared/i18n";
import { Link2, LockKeyhole, PanelLeft, Settings2 } from "lucide-react";
import { AssistantControls } from "../AssistantTools";
import type { ChatController } from "../useChatController";
import { useAdvancedFeatures } from "../../../shared/lib/advancedFeatures";

type Props = Pick<
  ChatController,
  | "chat"
  | "setRailOpen"
  | "setRailCollapsed"
  | "setDialog"
  | "busy"
  | "loading"
  | "reply"
  | "toggleAssistant"
>;

export function ConversationTitle({
  chat,
  setRailOpen,
  setRailCollapsed,
  setDialog,
  busy,
  loading,
  reply,
  toggleAssistant,
}: Props) {
  const advanced = useAdvancedFeatures();
  return (
    <header className="chat-header">
      <button
        className="icon-button chat-menu-button"
        aria-label={t("Show chats")}
        title={t("Show conversations")}
        onClick={() => {
          setRailCollapsed(false);
          setRailOpen(true);
          requestAnimationFrame(() =>
            document
              .querySelector<HTMLInputElement>(".chat-search input")
              ?.focus(),
          );
        }}
      >
        <PanelLeft size={19} />
      </button>
      <div className="chat-header-title">
        <button
          className="chat-rename-title"
          aria-label={t("Rename conversation")}
          disabled={!chat || busy || loading || !!reply}
          onClick={() => setDialog("rename")}
          title={t("Rename conversation")}
        >
          {chat?.title ||
            (loading ? t("Opening chat...") : t("New conversation"))}
        </button>
        <div>
          <span className="mini-dot" />
          {chat?.workspace_id
            ? chat.assistant_enabled
              ? t("Workspace connected")
              : t("Workspace paused")
            : (chat?.assistant_enabled ?? true)
              ? t("Assistant can search the web and use the app")
              : t("Chat only")}
        </div>
      </div>
      <div className="chat-header-actions">
        <AssistantControls
          compact
          enabled={chat?.assistant_enabled ?? true}
          disabled={
            busy ||
            loading ||
            !!chat?.archived ||
            (!!reply && !chat?.assistant_enabled)
          }
          onToggle={() => void toggleAssistant()}
        />
        {chat && (advanced || !!chat.context_chat_ids.length) && (
          <button
            className={`context-button ${chat.context_chat_ids.length ? "shared" : ""}`}
            disabled={!!reply || busy}
            onClick={() => setDialog("context")}
            title={t("Choose which other chats this conversation can see")}
          >
            {chat.context_chat_ids.length ? (
              <Link2 size={15} />
            ) : (
              <LockKeyhole size={15} />
            )}
            <span>
              {chat.context_chat_ids.length
                ? t("{value0} shared {value1}", {
                    value0: chat.context_chat_ids.length,
                    value1:
                      chat.context_chat_ids.length === 1 ? "chat" : "chats",
                  })
                : t("Isolated")}
            </span>
            <span className="sr-only">{t("Chat context")}</span>
          </button>
        )}
        <button
          className="icon-button chat-settings-button"
          aria-label={t("Chat settings")}
          title={t("Chat settings: responses, tools and model memory")}
          disabled={busy || loading}
          onClick={() => setDialog("settings")}
        >
          <Settings2 size={18} />
          <span>{t("Settings")}</span>
        </button>
      </div>
    </header>
  );
}
