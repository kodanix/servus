import { t } from "../../../shared/i18n";
import { useLayoutEffect, useRef } from "react";
import { chatApi } from "../api";
import { ChatComposer } from "./ChatComposer";
import { FolderRequests } from "../../folders/SharedFolders";
import { ConversationTitle } from "./ConversationTitle";
import { ChatHistory } from "./ChatHistory";
import { DocumentDraftNotice } from "../documentDraft";

import {
  ArrowDown,
  ArrowUp,
  Download,
  LoaderCircle,
  LockKeyhole,
} from "lucide-react";
import { api } from "../../../shared/api/client";
import { useAdvancedFeatures } from "../../../shared/lib/advancedFeatures";
import { HardwareHints } from "../../insights/HardwareHints";

import { ChatMessage } from "../ChatMessage";

import { ApprovalCard } from "../AssistantTools";
import { type TextModel } from "../types";

import type { ChatController } from "../useChatController";
type Props = Pick<
  ChatController,
  | "images"
  | "addImages"
  | "removeImage"
  | "models"
  | "chat"
  | "setPreferredModel"
  | "jobs"
  | "setArchived"
  | "setRailOpen"
  | "setRailCollapsed"
  | "setDialog"
  | "busy"
  | "setEditing"
  | "assistantStatus"
  | "approvals"
  | "loading"
  | "error"
  | "setError"
  | "atBottom"
  | "setAtBottom"
  | "contentRef"
  | "composerRef"
  | "bottomRef"
  | "message"
  | "reply"
  | "modelId"
  | "importing"
  | "refresh"
  | "setDraft"
  | "chooseChat"
  | "perform"
  | "saveChat"
  | "chooseModel"
  | "send"
  | "toggleAssistant"
  | "onNavigate"
>;
export function ConversationView({
  images,
  addImages,
  removeImage,
  models,
  chat,
  setPreferredModel,
  jobs,
  setArchived,
  setRailOpen,
  setRailCollapsed,
  setDialog,
  busy,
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
  importing,
  refresh,
  setDraft,
  chooseChat,
  perform,
  saveChat,
  chooseModel,
  send,
  toggleAssistant,
  onNavigate,
}: Props) {
  const advanced = useAdvancedFeatures();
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
  return (
    <>
      <section className="chat-main" aria-label={t("Chat conversation")}>
        <ConversationTitle
          chat={chat}
          setRailOpen={setRailOpen}
          setRailCollapsed={setRailCollapsed}
          setDialog={setDialog}
          busy={busy}
          loading={loading}
          reply={reply}
          toggleAssistant={toggleAssistant}
        />
        {!models.find((model) => model.id === modelId)?.execution && (
          <HardwareHints modelId={modelId} kind="text" />
        )}
        <div className="chat-reading-area">
          <div
            className="chat-scroll"
            ref={contentRef}
            onScroll={() => {
              const el = contentRef.current;
              if (el) {
                const near =
                  el.scrollHeight - el.scrollTop - el.clientHeight < 120;
                bottomRef.current = near;
                setAtBottom(near);
              }
            }}
          >
            {loading ? (
              <div className="chat-loading">
                <LoaderCircle size={22} className="spin" />
                {t("Opening your conversation…")}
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
                    key={m.id}
                    message={m}
                    chatId={chat.id}
                    animate={newMessages.has(m.id)}
                    jobMessage={jobs.find((j) => j.id === m.job_id)?.message}
                    actionsDisabled={!!reply || busy || !!chat.archived}
                    onBranch={() =>
                      void perform(async () => {
                        const result = await chatApi.request(
                          `/text/chats/${chat.id}/copy`,
                          { message_id: m.id },
                        );
                        chooseChat(result.id);
                        await refresh();
                      })
                    }
                    onRevise={() => {
                      if (m.role === "user")
                        setEditing({ id: m.id, content: m.content });
                      else
                        void perform(async () => {
                          const result = await chatApi.request(
                            `/text/chats/${chat.id}/revise`,
                            { message_id: m.id },
                          );
                          chooseChat(result.id);
                          await refresh();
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
              <div className="chat-welcome">
                {advanced && !!models.length && (
                  <div className="starter-shortcut">
                    <button
                      className="text-button"
                      disabled={busy || !!importing}
                      onClick={() =>
                        void perform(async () => {
                          const result = await api<{
                            installed?: boolean;
                            model?: TextModel;
                          }>("/assistant/setup", {});
                          if (result.model) setPreferredModel(result.model.id);
                          await refresh();
                        })
                      }
                    >
                      {assistantStatus?.default_model_id
                        ? t("Enable the Servus guide skill")
                        : t("Set up recommended starter")}
                    </button>
                    <span>
                      {assistantStatus?.default_repo}
                      {t(" · matched to your hardware")}
                    </span>
                  </div>
                )}
                <span className="chat-welcome-mark">
                  <img src="/mark.png" alt="" />
                </span>
                <p className="eyebrow">{t("YOUR MODELS. YOUR WORDS.")}</p>
                <h2>{t("What’s on your mind?")}</h2>
                <p>
                  {models.length
                    ? t("A fresh conversation with your chosen model.")
                    : t(
                        "Download a free AI model to start. It runs on your computer.",
                      )}
                </p>
                {!models.length ? (
                  <div className="assistant-setup">
                    <button
                      className="button primary"
                      disabled={!!importing || busy}
                      onClick={() =>
                        void perform(async () => {
                          await api("/assistant/setup", {});
                          await refresh();
                        })
                      }
                    >
                      {importing ? (
                        <LoaderCircle size={17} className="spin" />
                      ) : (
                        <Download size={17} />
                      )}
                      {importing
                        ? t("Downloading the recommended model…")
                        : t("Download the recommended model")}
                    </button>
                    <p className="field-hint">
                      {t(
                        "Picked for your computer · about {value0} GB · free to use · runs offline after download",
                        {
                          value0: assistantStatus?.default_model_size_gb || "…",
                        },
                      )}
                    </p>
                    <button
                      className="text-button"
                      disabled={!!importing}
                      onClick={() => setDialog("models")}
                    >
                      {t("I already have a model")}
                    </button>
                  </div>
                ) : (
                  <div className="chat-starters">
                    {((chat?.assistant_enabled ?? true)
                      ? [
                          t("Show my installed models"),
                          t(
                            "Set up an image project where I just type a prompt",
                          ),
                          t("Help me organize my projects"),
                        ]
                      : [
                          t("Help me develop an idea"),
                          t("Explain something simply"),
                          t("Help me write a first draft"),
                        ]
                    ).map((text) => (
                      <button
                        key={text}
                        onClick={() => {
                          setDraft(text + ": ");
                          composerRef.current?.focus();
                        }}
                      >
                        {text}
                        <ArrowUp size={14} />
                      </button>
                    ))}
                  </div>
                )}
                <span className="chat-privacy-line">
                  <LockKeyhole size={13} />
                  {t(
                    "Other chats stay separate unless you choose to share them.",
                  )}
                </span>
              </div>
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
              <ArrowDown size={14} />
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
        <ChatComposer
          images={images}
          addImages={addImages}
          removeImage={removeImage}
          models={models}
          chat={chat}
          setArchived={setArchived}
          setDialog={setDialog}
          busy={busy}
          loading={loading}
          error={error}
          setError={setError}
          composerRef={composerRef}
          message={message}
          reply={reply}
          modelId={modelId}
          refresh={refresh}
          setDraft={setDraft}
          perform={perform}
          saveChat={saveChat}
          chooseModel={chooseModel}
          send={send}
        />
      </section>
    </>
  );
}
