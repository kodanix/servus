import { useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, LoaderCircle, Upload } from "lucide-react";
import { t } from "../../../shared/i18n";
import { FolderRequests } from "../../folders/SharedFolders";
import { HardwareHints } from "../../insights/HardwareHints";
import { ApprovalCard } from "../AssistantTools";
import { chatApi } from "../api";
import { ChatMessage } from "../ChatMessage";
import { DocumentDraftNotice } from "../documentDraft";
import type { ChatController } from "../useChatController";
import { ChatComposer } from "./ChatComposer";
import { ChatHistory } from "./ChatHistory";
import { ChatWelcome } from "./ChatWelcome";
import { ConversationTitle } from "./ConversationTitle";

export function ConversationView({
  controller,
}: {
  controller: ChatController;
}) {
  const {
    attachments,
    models,
    chat,
    jobs,
    busy,
    setEditing,
    approvals,
    loading,
    atBottom,
    setAtBottom,
    contentRef,
    bottomRef,
    reply,
    modelId,
    refresh,
    chooseChat,
    chooseModel,
    perform,
    send,
    onNavigate,
  } = controller;
  const [dragging, setDragging] = useState(false);
  const seen = useRef({
    chatId: chat?.id,
    ids: new Set(chat?.messages.map((message) => message.id)),
  });
  const newMessages = new Set(
    seen.current.chatId === chat?.id
      ? chat?.messages
          .filter((message) => !seen.current.ids.has(message.id))
          .map((message) => message.id)
      : [],
  );
  useLayoutEffect(() => {
    seen.current = {
      chatId: chat?.id,
      ids: new Set(chat?.messages.map((message) => message.id)),
    };
  }, [chat]);
  const openResult = (path: string, body: object) =>
    perform(async () => {
      const result = await chatApi.request(path, body);
      chooseChat(result.id);
      await refresh();
    });
  return (
    <section
      className="chat-main"
      aria-label={t("Chat conversation")}
      onDragOver={(event) => {
        if (chat?.archived || !event.dataTransfer.types.includes("Files"))
          return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node))
          setDragging(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        setDragging(false);
        attachments.add(Array.from(event.dataTransfer.files));
      }}
    >
      <ConversationTitle controller={controller} />
      {!models.find((model) => model.id === modelId)?.execution && (
        <HardwareHints modelId={modelId} kind="text" />
      )}
      <div className="chat-reading-area">
        <div
          className="chat-scroll"
          ref={contentRef}
          onScroll={() => {
            const el = contentRef.current;
            if (!el) return;
            const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
            bottomRef.current = near;
            setAtBottom(near);
          }}
        >
          {loading ? (
            <div className="chat-loading" role="status">
              <LoaderCircle size={22} className="spin" />
              <span className="sr-only">{t("Opening your conversation…")}</span>
            </div>
          ) : chat?.messages.length ? (
            <ChatHistory
              key={chat.id}
              messages={chat.messages}
              scrollRef={contentRef}
              bottomRef={bottomRef}
              renderMessage={(m) => (
                <ChatMessage
                  onNavigate={onNavigate}
                  message={m}
                  chatId={chat.id}
                  animate={newMessages.has(m.id)}
                  job={
                    ["queued", "running"].includes(m.status)
                      ? jobs.find((j) => j.id === m.job_id)
                      : undefined
                  }
                  actionsDisabled={!!reply || busy || !!chat.archived}
                  onUseModel={(id) => void perform(() => chooseModel(id))}
                  onBranch={() =>
                    void openResult(`/text/chats/${chat.id}/copy`, {
                      message_id: m.id,
                    })
                  }
                  onRevise={() => {
                    if (m.role === "user")
                      setEditing({ id: m.id, content: m.content });
                    else
                      void openResult(`/text/chats/${chat.id}/revise`, {
                        message_id: m.id,
                      });
                  }}
                />
              )}
            >
              {approvals
                .filter((a) => a.actor.chat_id === chat.id)
                .map((a) => (
                  <ApprovalCard key={a.id} approval={a} onChanged={refresh} />
                ))}
            </ChatHistory>
          ) : (
            <ChatWelcome controller={controller} />
          )}
        </div>
        {!atBottom && (
          <button
            className="jump-latest"
            onClick={() => {
              contentRef.current?.scrollTo({
                top: contentRef.current.scrollHeight,
                behavior: "smooth",
              });
              bottomRef.current = true;
              setAtBottom(true);
            }}
          >
            <ArrowDown size={16} />
            {t("Latest message")}
          </button>
        )}
      </div>
      {chat && <DocumentDraftNotice key={chat.id} chatId={chat.id} />}
      {chat?.assistant_enabled && (
        <FolderRequests
          key={`folders-${chat.id}`}
          chatId={chat.id}
          disabled={busy || !!reply}
          onAllowed={(request) => void send(request)}
        />
      )}
      <ChatComposer controller={controller} />
      {dragging && (
        <div className="drop-target" aria-hidden="true">
          <Upload size={34} />
          {t("Drop to add")}
        </div>
      )}
    </section>
  );
}
