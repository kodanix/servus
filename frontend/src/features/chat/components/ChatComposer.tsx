import { t } from "../../../shared/i18n";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  DictationControl,
  type DictationHandle,
} from "../../dictation/DictationControl";
import { languageName, useDictationPreference } from "../../dictation/state";
import { ImageDraft } from "./ChatImages";
import { useAdvancedFeatures } from "../../../shared/lib/advancedFeatures";
import { friendlyModelName } from "../../../shared/lib/modelNames";
import {
  Archive,
  ArrowUp,
  Box,
  LoaderCircle,
  Plus,
  Paperclip,
  RotateCcw,
  Square,
  X,
} from "lucide-react";
import { api } from "../../../shared/api/client";
import { useRuntime } from "../../../shared/api/resources";
import { Select } from "../../../shared/ui/Select";

import type { ChatController } from "../useChatController";
type Props = Pick<
  ChatController,
  | "images"
  | "addImages"
  | "removeImage"
  | "models"
  | "chat"
  | "setArchived"
  | "setDialog"
  | "busy"
  | "loading"
  | "error"
  | "setError"
  | "composerRef"
  | "message"
  | "reply"
  | "modelId"
  | "refresh"
  | "setDraft"
  | "perform"
  | "saveChat"
  | "chooseModel"
  | "send"
>;
export function ChatComposer({
  images,
  addImages,
  removeImage,
  models,
  chat,
  setArchived,
  setDialog,
  busy: chatBusy,
  loading,
  error,
  setError,
  composerRef,
  message,
  reply,
  modelId,
  refresh,
  setDraft,
  perform,
  saveChat,
  chooseModel,
  send,
}: Props) {
  const advanced = useAdvancedFeatures();
  const imageInput = useRef<HTMLInputElement>(null);
  const { pinned } = useDictationPreference();
  const [dictatedLanguage, setDictatedLanguage] = useState("");
  const [dictating, setDictating] = useState(false);
  const dictation = useRef<DictationHandle>(null);
  const submitting = useRef(false);
  const [finishingDictation, setFinishingDictation] = useState(false);
  const busy = chatBusy || finishingDictation;
  const latestSend = useRef(send);
  latestSend.current = send;
  const [dictationCancel, setDictationCancel] = useState(0);
  const [dictationUndo, setDictationUndo] = useState<{
    base: string;
    next: string;
  } | null>(null);
  const speechDraft = useRef<{
    key: string;
    base: string;
    expected: string;
  } | null>(null);
  const draftKey = chat?.id || "new";
  const latestDraft = useRef({ key: draftKey, message });
  latestDraft.current = { key: draftKey, message };
  useEffect(() => {
    setDictatedLanguage("");
    setDictating(false);
    setDictationUndo(null);
    speechDraft.current = null;
  }, [draftKey]);
  useEffect(() => {
    if (!message) setDictatedLanguage("");
  }, [message]);
  const { data: runtime } = useRuntime();
  const focus =
    runtime?.chat_focus?.chat_id === chat?.id ? runtime?.chat_focus : null;
  const preparingModel =
    focus?.phase === "loading" || focus?.phase === "waiting";
  const modelHint =
    focus?.phase === "error"
      ? t("Model preparation failed. Send a message to retry.")
      : null;
  const selectedModel = models.find((model) => model.id === modelId);
  async function submit() {
    if (
      submitting.current ||
      busy ||
      loading ||
      reply ||
      !modelId ||
      chat?.archived
    )
      return;
    const key = draftKey;
    submitting.current = true;
    setFinishingDictation(true);
    try {
      const finished = await (dictation.current?.finish() ?? true);
      if (!finished || latestDraft.current.key !== key) return;
      await latestSend.current(latestDraft.current.message);
    } finally {
      submitting.current = false;
      setFinishingDictation(false);
    }
  }
  useLayoutEffect(() => {
    const input = composerRef.current;
    if (!input) return;
    const resize = () => {
      input.style.height = "auto";
      input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
    };
    resize();
    let width = input.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width === input.clientWidth) return;
      width = input.clientWidth;
      resize();
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, [message, composerRef, chat?.id, chat?.archived]);
  return (
    <>
      <div className="chat-compose-area">
        {error && (
          <div className="chat-error" role="alert">
            <span>{error}</span>
            <button
              className="icon-button"
              aria-label={t("Dismiss chat error")}
              onClick={() => setError("")}
            >
              <X size={15} />
            </button>
          </div>
        )}
        {chat?.archived ? (
          <div className="archived-chat-banner">
            <Archive size={18} />
            <span>{t("This chat is archived. Its messages are saved.")}</span>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  await saveChat({ archived: false });
                  setArchived(false);
                })
              }
            >
              <RotateCcw size={14} />
              {t("Restore chat")}
            </button>
          </div>
        ) : (
          <form
            className="chat-composer"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {!!images.length && (
              <div className="chat-image-drafts">
                {images.map((file, index) => (
                  <ImageDraft
                    key={`${file.name}-${index}`}
                    file={file}
                    disabled={busy}
                    onRemove={() => removeImage(index)}
                  />
                ))}
                <p className="field-hint">
                  {t(
                    "Reads text in screenshots locally. Visual details are not interpreted.",
                  )}
                </p>
              </div>
            )}
            <textarea
              data-chat-composer="true"
              ref={composerRef}
              aria-label={t("Message")}
              value={message}
              maxLength={20000}
              rows={1}
              disabled={busy || loading}
              placeholder={
                models.length
                  ? (chat?.assistant_enabled ?? true)
                    ? t("Ask Servus to help or take an action…")
                    : t("Message your model (chat only)…")
                  : t("Download a model to start chatting…")
              }
              onChange={(e) => {
                speechDraft.current = null;
                setDictationCancel((value) => value + 1);
                setDictationUndo(null);
                latestDraft.current = {
                  key: draftKey,
                  message: e.target.value,
                };
                setDraft(e.target.value);
              }}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData.files).filter((file) =>
                  file.type.startsWith("image/"),
                );
                if (files.length) {
                  e.preventDefault();
                  addImages(files);
                }
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  void submit();
                }
              }}
            />
            <div className="composer-toolbar">
              <input
                ref={imageInput}
                type="file"
                hidden
                multiple
                accept="image/png,image/jpeg,image/webp"
                aria-label={t("Screenshot attachments")}
                onChange={(e) => {
                  addImages(Array.from(e.target.files || []));
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                className="icon-button"
                aria-label={t("Attach screenshots")}
                title={t("Attach screenshots · reads text locally")}
                disabled={busy || loading || images.length >= 4}
                onClick={() => imageInput.current?.click()}
              >
                <Paperclip size={17} />
              </button>
              <div className="composer-model">
                {preparingModel ? (
                  <span
                    role="status"
                    aria-label={t("Loading selected model")}
                    title={t("Loading selected model")}
                  >
                    <LoaderCircle
                      size={14}
                      className="spin"
                      aria-hidden="true"
                    />
                  </span>
                ) : (
                  <Box size={14} />
                )}
                <Select
                  aria-label={t("Chat model")}
                  value={modelId}
                  disabled={!!reply || busy || loading || !models.length}
                  onValueChange={(nextValue) =>
                    void perform(() => chooseModel(nextValue))
                  }
                >
                  <option value="" disabled>
                    {t("Choose text model")}
                  </option>
                  <optgroup label={t("Local models")}>
                    {models
                      .filter((m) => m.execution !== "provider")
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {advanced ? m.name : friendlyModelName(m.name)}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label={t("API connections")}>
                    {models
                      .filter((m) => m.execution === "provider")
                      .map((m) => (
                        <option key={m.id} value={m.id} disabled={!m.has_key}>
                          {m.name} · {m.provider_name}
                          {!m.has_key ? t(" · reconnect key") : ""}
                        </option>
                      ))}
                  </optgroup>
                </Select>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={t("Import or choose text model")}
                  title={t("Add or choose a chat model")}
                  disabled={!!reply || busy}
                  onClick={() => setDialog("models")}
                >
                  <Plus size={15} />
                </button>
              </div>
              {pinned && (
                <DictationControl
                  key={draftKey}
                  ref={dictation}
                  disabled={chatBusy || loading}
                  context={message}
                  cancelSignal={dictationCancel}
                  onActiveChange={setDictating}
                  onStart={() => {
                    const base = latestDraft.current.message;
                    speechDraft.current = {
                      key: draftKey,
                      base,
                      expected: base,
                    };
                    setDictationUndo(null);
                  }}
                  onTranscript={(result) => {
                    const speech = speechDraft.current;
                    if (
                      !speech ||
                      speech.key !== draftKey ||
                      latestDraft.current.key !== draftKey ||
                      latestDraft.current.message !== speech.expected
                    )
                      return;
                    const previous = speech.base;
                    const next =
                      previous +
                      (previous && result.text && !/\s$/.test(previous)
                        ? " "
                        : "") +
                      result.text;
                    if (next.length > 20000)
                      throw new Error(
                        t(
                          "This transcript will not fit in your current draft. Copy it below, then shorten the draft.",
                        ),
                      );
                    setDraft(next);
                    speech.expected = next;
                    latestDraft.current = { key: draftKey, message: next };
                    setDictationUndo(
                      next === previous ? null : { base: previous, next },
                    );
                    if (result.language)
                      setDictatedLanguage(languageName(result.language));
                    if (result.final)
                      requestAnimationFrame(() => composerRef.current?.focus());
                  }}
                />
              )}
              {reply ? (
                <button
                  type="button"
                  className="chat-send stop"
                  aria-label={t("Stop reply")}
                  disabled={busy}
                  title={t("Stop reply")}
                  onClick={() =>
                    void perform(async () => {
                      await api(`/text/chats/${chat!.id}/stop`, {});
                      await refresh();
                    })
                  }
                >
                  <Square size={15} fill="currentColor" />
                </button>
              ) : (
                <button
                  className="chat-send"
                  aria-label={t("Send message")}
                  title={t("Send message")}
                  disabled={
                    (!message.trim() && !images.length && !dictating) ||
                    !modelId ||
                    busy ||
                    loading ||
                    (selectedModel?.execution === "provider" &&
                      !selectedModel.has_key)
                  }
                >
                  {busy ? (
                    <LoaderCircle size={18} className="spin" />
                  ) : (
                    <ArrowUp size={19} />
                  )}
                </button>
              )}
            </div>
          </form>
        )}
        {dictatedLanguage && (
          <p className="dictation-note">
            {t("Dictated · ")}
            {dictatedLanguage}
            {t(" · review before sending")}
          </p>
        )}
        {!dictating && dictationUndo && message === dictationUndo.next && (
          <button
            className="dictation-undo"
            type="button"
            onClick={() => {
              setDraft(dictationUndo.base);
              setDictationUndo(null);
              setDictatedLanguage("");
            }}
          >
            <RotateCcw size={12} /> {t("Undo dictation")}
          </button>
        )}
        {selectedModel?.execution === "provider" && (
          <p className="chat-provider-notice">
            {t(
              "Messages, selected shared context and authorized tool results are sent to ",
            )}
            <strong>{selectedModel.provider_name}</strong>
            {t(". API usage may be billed.")}{" "}
            {selectedModel.has_key
              ? ""
              : t("Reconnect this provider in Models > Providers.")}
          </p>
        )}
        <div className="composer-footnote">
          <span>
            {reply
              ? selectedModel?.execution === "provider"
                ? t("Provider is replying · stopping may not stop billing")
                : t("Working on your machine · you can switch chats")
              : modelHint || t("Enter to send · Shift + Enter for a new line")}
          </span>
          <span>{t("Models can make mistakes.")}</span>
        </div>
      </div>
    </>
  );
}
