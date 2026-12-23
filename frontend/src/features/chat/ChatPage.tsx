import { t } from "../../shared/i18n";
import { chatApi } from "./api";
import { RenameChatDialog } from "./components/RenameChatDialog";
import { DeleteChatDialog } from "./components/DeleteChatDialog";
import { ConversationView } from "./components/ConversationView";

import { Modal } from "../../shared/ui/Modal";
import { ProfilesDialog } from "./ProfilesDialog";

import { ConnectionsDialog, type WorkspaceTarget } from "./AssistantTools";
import { ContextDialog } from "./ChatDialogs";
import { ConversationSettings } from "./components/ConversationSettings";
import { TextModelsDialog } from "./TextModelsDialog";

import "./text.css";
import "./conversation.css";
import { useChatController } from "./useChatController";

export function ChatPage({
  onNavigate,
}: {
  onNavigate: (target: WorkspaceTarget) => void;
}) {
  const controller = useChatController({ onNavigate });
  const {
    models,
    chat,
    dialog,
    setDialog,
    busy,
    editing,
    setEditing,
    assistantStatus,
    approvals,
    loading,
    error,
    reply,
    modelId,
    refresh,
    chooseChat,
    perform,
    saveChat,
    deleteChat,
    chooseModel,
  } = controller;
  return (
    <main className="text-page">
      <ConversationView controller={controller} />
      {dialog === "models" && (
        <TextModelsDialog
          models={models.filter((m) => m.execution !== "provider")}
          onClose={() => setDialog(null)}
          onUse={(id) =>
            void perform(async () => {
              await chooseModel(id);
              setDialog(null);
            })
          }
          onImported={() => void refresh()}
        />
      )}
      {dialog === "profiles" && (
        <ProfilesDialog
          chat={chat}
          models={models}
          modelId={modelId}
          onClose={() => setDialog(null)}
          onApplied={(result) => {
            chooseChat(result.id);
            void refresh();
          }}
        />
      )}
      {editing && chat && (
        <Modal
          title={t("Edit and send again")}
          onClose={() => setEditing(null)}
        >
          <p className="field-hint">
            {t(
              "This continues in a copy of the chat. The original stays as it is.",
            )}
          </p>
          <textarea
            aria-label={t("Edit message")}
            rows={6}
            maxLength={20000}
            value={editing.content}
            onChange={(e) =>
              setEditing({ ...editing, content: e.target.value })
            }
          />
          <button
            className="button primary"
            disabled={busy || !editing.content.trim()}
            onClick={() =>
              void perform(async () => {
                const result = await chatApi.request(
                  `/text/chats/${chat.id}/revise`,
                  { message_id: editing.id, content: editing.content },
                );
                setEditing(null);
                chooseChat(result.id);
                await refresh();
              })
            }
          >
            {t("Send")}
          </button>
        </Modal>
      )}
      {dialog === "context" && chat && (
        <ContextDialog
          chat={chat}
          onClose={() => setDialog(null)}
          onSave={saveChat}
        />
      )}
      {dialog === "settings" && (
        <ConversationSettings
          chat={chat}
          models={models}
          modelId={modelId}
          busy={busy}
          loading={loading}
          reply={reply}
          error={error}
          setDialog={setDialog}
          perform={perform}
          saveChat={saveChat}
          chooseChat={chooseChat}
          refresh={refresh}
          onNavigate={onNavigate}
        />
      )}
      {dialog === "delete" && chat && (
        <DeleteChatDialog
          chat={chat}
          onClose={() => setDialog("settings")}
          onDelete={deleteChat}
        />
      )}
      {dialog === "rename" && chat && (
        <RenameChatDialog
          chat={chat}
          onSave={saveChat}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "connections" && (
        <ConnectionsDialog
          status={assistantStatus}
          approvals={approvals}
          onClose={() => setDialog(null)}
          onChanged={refresh}
        />
      )}
    </main>
  );
}
