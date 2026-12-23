import { Link2, Settings2 } from "lucide-react";
import { t } from "../../../shared/i18n";
import { useAdvancedFeatures } from "../../../shared/lib/advancedFeatures";
import type { ChatController } from "../useChatController";

export function ConversationTitle({
  controller: { chat, setDialog, busy, loading, reply },
}: {
  controller: ChatController;
}) {
  const advanced = useAdvancedFeatures();
  const shared = chat?.context_chat_ids.length || 0;
  return (
    <header className="chat-header">
      <button
        className="chat-rename-title"
        aria-label={t("Rename conversation")}
        disabled={!chat || busy || loading || !!reply}
        onClick={() => setDialog("rename")}
        title={t("Rename conversation")}
      >
        {chat?.title || t("New chat")}
      </button>
      {chat?.assistant_enabled === false && (
        <span className="chat-header-note">{t("Chat only")}</span>
      )}
      {chat?.workspace_id && (
        <span className="chat-header-note">
          {chat.assistant_enabled
            ? t("Workspace connected")
            : t("Workspace paused")}
        </span>
      )}
      {chat && (advanced || !!shared) && (
        <button
          className={`context-button ${shared ? "shared" : ""}`}
          disabled={!!reply || busy}
          onClick={() => setDialog("context")}
          title={t("Choose which other chats this conversation can see")}
        >
          <Link2 size={16} />
          <span>
            {shared
              ? t("Sees {count} other chats", { count: shared })
              : t("Other chats")}
          </span>
        </button>
      )}
      <button
        className="icon-button chat-settings-button"
        aria-label={t("Chat settings")}
        title={t("Chat settings")}
        disabled={busy || loading}
        onClick={() => setDialog("settings")}
      >
        <Settings2 size={19} />
      </button>
    </header>
  );
}
