import { t } from "../../shared/i18n";
import { chatApi } from "./api";
import { RenameChatDialog } from "./components/RenameChatDialog";
import { DeleteChatDialog } from "./components/DeleteChatDialog";
import { ConversationList } from "./components/ConversationList";
import { ConversationView } from "./components/ConversationView";

import { Modal } from "../../shared/ui/Modal";
import { ProfilesDialog } from "./ProfilesDialog";

import { ConnectionsDialog, type WorkspaceTarget } from "./AssistantTools";
import { ContextDialog } from "./ChatDialogs";
import { ConversationSettings } from "./components/ConversationSettings";
import { TextModelsDialog } from "./TextModelsDialog";

import "./text.css";
import { useChatController } from "./useChatController";

export function ChatPage({
  onNavigate,
}: {
  onNavigate: (target: WorkspaceTarget) => void;
}) {
  const {
    nextCursor,
    chatTotal,
    listing,
    searching,
    loadMoreChats,
    images,
    addImages,
    removeImage,
    models,
    chats,
    chat,
    chatId,
    setPreferredModel,
    jobs,
    query,
    setQuery,
    archived,
    setArchived,
    railOpen,
    setRailOpen,
    railCollapsed,
    setRailCollapsed,
    dialog,
    setDialog,
    busy,
    editing,
    setEditing,
    assistantStatus,
    approvals,
    loading,
    error,
    setError,
    atBottom,
    setAtBottom,
    contentRef,
    composerRef,
    bottomRef,
    message,
    reply,
    modelId,
    visibleChats,
    importing,
    refresh,
    setDraft,
    chooseChat,
    perform,
    saveChat,
    deleteChat,
    chooseModel,
    send,
    newChat,
    toggleAssistant,
  } = useChatController({ onNavigate });
  return (
    <main
      className={`text-page ${railOpen ? "rail-open" : ""} ${railCollapsed ? "rail-collapsed" : ""}`}
    >
      {railOpen && (
        <button
          className="chat-rail-backdrop"
          aria-label={t("Close chat list")}
          onClick={() => setRailOpen(false)}
        />
      )}
      <ConversationList
        nextCursor={nextCursor}
        chatTotal={chatTotal}
        listing={listing}
        searching={searching}
        loadMoreChats={loadMoreChats}
        chatId={chatId}
        query={query}
        setQuery={setQuery}
        archived={archived}
        setArchived={setArchived}
        setRailOpen={setRailOpen}
        setRailCollapsed={setRailCollapsed}
        setDialog={setDialog}
        busy={busy}
        reply={reply}
        visibleChats={visibleChats}
        chooseChat={chooseChat}
        newChat={newChat}
      />
      <ConversationView
        images={images}
        addImages={addImages}
        removeImage={removeImage}
        models={models}
        chat={chat}
        setPreferredModel={setPreferredModel}
        jobs={jobs}
        setArchived={setArchived}
        setRailOpen={setRailOpen}
        setRailCollapsed={setRailCollapsed}
        setDialog={setDialog}
        busy={busy}
        setEditing={setEditing}
        assistantStatus={assistantStatus}
        approvals={approvals}
        loading={loading}
        error={error}
        setError={setError}
        atBottom={atBottom}
        setAtBottom={setAtBottom}
        contentRef={contentRef}
        composerRef={composerRef}
        bottomRef={bottomRef}
        message={message}
        reply={reply}
        modelId={modelId}
        importing={importing}
        refresh={refresh}
        setDraft={setDraft}
        chooseChat={chooseChat}
        perform={perform}
        saveChat={saveChat}
        chooseModel={chooseModel}
        send={send}
        toggleAssistant={toggleAssistant}
        onNavigate={onNavigate}
      />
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
          title={t("Edit and retry in a branch")}
          onClose={() => setEditing(null)}
        >
          <p className="field-hint">
            {t(
              "Your original conversation is kept. The new branch starts here with Assistant mode off, so earlier tool actions are not repeated.",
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
            {t("Send revised message")}
          </button>
        </Modal>
      )}
      {dialog === "context" && chat && (
        <ContextDialog
          chat={chat}
          chats={chats}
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
          toggleAssistant={toggleAssistant}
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
