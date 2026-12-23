import { t } from "../../../shared/i18n";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  DictationControl,
  type DictationHandle,
} from "../../dictation/DictationControl";
import { languageName, useDictationPreference } from "../../dictation/state";
import { FILE_TYPES } from "../../files/api";
import { FileIcon, kindOfName } from "../../files/FileIcon";
import type { FileKind } from "../../files/api";
import { isImage } from "../useAttachments";
import { ImageDraft } from "./ChatImages";
import { useAdvancedFeatures } from "../../../shared/lib/advancedFeatures";
import { friendlyModelName } from "../../../shared/lib/modelNames";
import {
  Archive,
  ArrowUp,
  LoaderCircle,
  Plus,
  RotateCcw,
  Square,
  X,
} from "lucide-react";
import { api } from "../../../shared/api/client";
import { useRuntime } from "../../../shared/api/resources";
import { Select } from "../../../shared/ui/Select";

import type { ChatController } from "../useChatController";
export function ChatComposer({
  controller: {
    attachments,
    models,
    chat,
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
    onNavigate,
  },
}: {
  controller: ChatController;
}) {
  const advanced = useAdvancedFeatures();
  const fileInput = useRef<HTMLInputElement>(null);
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
              onClick={() => void perform(() => saveChat({ archived: false }))}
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
            {(!!attachments.files.length || !!attachments.saved.length) && (
              <div className="chat-drafts">
                {attachments.saved.map((file) => (
                  <FileDraft
                    key={file.id}
                    name={file.name}
                    kind={file.kind}
                    disabled={busy}
                    onRemove={() => attachments.removeSaved(file.id)}
                  />
                ))}
                {attachments.files.map((file, index) =>
                  isImage(file) ? (
                    <ImageDraft
                      key={`${file.name}-${index}`}
                      file={file}
                      disabled={busy}
                      onRemove={() => attachments.remove(index)}
                    />
                  ) : (
                    <FileDraft
                      key={`${file.name}-${index}`}
                      name={file.name}
                      kind={kindOfName(file.name)}
                      disabled={busy}
                      onRemove={() => attachments.remove(index)}
                    />
                  ),
                )}
                {attachments.files.some(isImage) && (
                  <p className="field-hint">
                    {t(
                      "Servus reads the text in pictures, not what they show.",
                    )}
                  </p>
                )}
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
                  ? t("Ask for anything")
                  : t("Get a model first, then write here")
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
                const files = Array.from(e.clipboardData.files);
                if (files.length) {
                  e.preventDefault();
                  attachments.add(files);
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
                ref={fileInput}
                type="file"
                hidden
                multiple
                accept={FILE_TYPES}
                aria-label={t("Files to attach")}
                onChange={(e) => {
                  attachments.add(Array.from(e.target.files || []));
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                className="icon-button composer-add"
                aria-label={t("Add files or pictures")}
                title={t("Add files or pictures")}
                disabled={busy || loading}
                onClick={() => fileInput.current?.click()}
              >
                <Plus size={20} />
              </button>
              <div className="composer-model">
                {preparingModel && (
                  <LoaderCircle
                    size={15}
                    className="spin"
                    role="status"
                    aria-label={t("Loading selected model")}
                  />
                )}
                <Select
                  aria-label={t("Chat model")}
                  value={modelId}
                  disabled={!!reply || busy || loading}
                  onValueChange={(nextValue) => {
                    if (nextValue === "more") onNavigate("models");
                    else void perform(() => chooseModel(nextValue));
                  }}
                >
                  <option value="" disabled>
                    {t("Choose a model")}
                  </option>
                  <optgroup label={t("On this computer")}>
                    {models
                      .filter((m) => m.execution !== "provider")
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {advanced ? m.name : friendlyModelName(m.name)}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label={t("Cloud AI")}>
                    {models
                      .filter((m) => m.execution === "provider")
                      .map((m) => (
                        <option key={m.id} value={m.id} disabled={!m.has_key}>
                          {t("{model} from {service}", {
                            model: m.name,
                            service: m.provider_name || "",
                          })}
                          {!m.has_key ? t(" (key missing)") : ""}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label={t("More")}>
                    <option value="more">{t("Get more models")}</option>
                  </optgroup>
                </Select>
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
                    (!message.trim() &&
                      !attachments.files.length &&
                      !attachments.saved.length &&
                      !dictating) ||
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
            {t("Dictated in {language}. Check it before sending.", {
              language: dictatedLanguage,
            })}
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
        <p className="composer-footnote">
          {modelHint ||
            (selectedModel?.execution === "provider"
              ? selectedModel.has_key
                ? t(
                    "What you write goes to {service}, which may charge for it.",
                    { service: selectedModel.provider_name || "" },
                  )
                : t(
                    "The key for this service is missing. Add it under Models, Cloud AI.",
                  )
              : t("AI can make mistakes. Check what matters."))}
        </p>
      </div>
    </>
  );
}

function FileDraft({
  name,
  kind,
  disabled,
  onRemove,
}: {
  name: string;
  kind: FileKind;
  disabled: boolean;
  onRemove: () => void;
}) {
  return (
    <div className="chat-file-draft">
      <FileIcon kind={kind} size={18} />
      <span title={name}>{name}</span>
      <button
        className="icon-button"
        type="button"
        disabled={disabled}
        aria-label={t("Remove {value0}", { value0: name })}
        onClick={onRemove}
      >
        <X size={15} />
      </button>
    </div>
  );
}
