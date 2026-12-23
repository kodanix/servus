import { t } from "../../shared/i18n";
import { changed, subscribeChanges } from "../../shared/api/changes";
import { useCallback, useEffect, useRef, useState } from "react";
import { jobsResource, useJobs } from "../../shared/api/resources";
import { useAsyncAction } from "../../shared/hooks/useAsyncAction";
import {
  readJsonPreference,
  writeJsonPreference,
} from "../../shared/lib/preferences";
import { modelsApi } from "../models/api";
import { chatApi } from "./api";
import { isImage, useAttachments } from "./useAttachments";
import { readDocumentDraft } from "./documentDraft";
import { selectChat, useSelectedChat } from "./selectedChat";

import { api, errorMessage } from "../../shared/api/client";

import { type WorkspaceTarget } from "./AssistantTools";
import type { Approval, AssistantStatus } from "./types";
import { activeReply, type Chat, type TextModel } from "./types";
function savedDrafts(): Record<string, string> {
  return readJsonPreference(
    "servus.text.drafts",
    {},
    (value): value is Record<string, string> =>
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.values(value).every((item) => typeof item === "string"),
  );
}

export function useChatController({
  onNavigate,
}: {
  onNavigate: (target: WorkspaceTarget) => void;
}) {
  const { busy, error, setError, perform } = useAsyncAction({});

  const [models, setModels] = useState<TextModel[]>([]);
  const [chat, setChat] = useState<Chat | null>(null);
  const chatId = useSelectedChat();
  const [preferredModel, setPreferredModel] = useState(
    () => localStorage.getItem("servus.text.model") || "",
  );
  const { data: jobs } = useJobs();
  const [drafts, setDraftState] = useState(savedDrafts);
  const draftsRef = useRef(drafts);
  const [dialog, setDialog] = useState<
    | "models"
    | "context"
    | "settings"
    | "connections"
    | "profiles"
    | "delete"
    | "rename"
    | null
  >(null);

  const [editing, setEditing] = useState<{
    id: string;
    content: string;
  } | null>(null);
  const [assistantStatus, setAssistantStatus] =
    useState<AssistantStatus | null>(null);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [loading, setLoading] = useState(false);

  const [atBottom, setAtBottom] = useState(true);
  const idRef = useRef(chatId);
  const contentRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const requestEpoch = useRef(0);
  const bottomRef = useRef(true);
  idRef.current = chatId;
  const message = drafts[chatId || "new"] || "";
  const attachments = useAttachments(chatId || "new", setError);
  const reply = activeReply(chat);
  const modelId =
    chat?.model_id ||
    (models.some((m) => m.id === preferredModel)
      ? preferredModel
      : assistantStatus?.default_model_id || models[0]?.id) ||
    "";
  const importing = jobs.find(
    (j) =>
      ["text-download", "text-import"].includes(j.kind) &&
      ["queued", "running"].includes(j.status),
  );
  const refresh = useCallback(async (refreshJobs = true) => {
    if (refreshJobs) await jobsResource.refresh();
    const [nextModels, providerModels, nextAssistant, nextApprovals] =
      await Promise.all([
        modelsApi.text(),
        api<TextModel[]>("/providers/models"),
        api<AssistantStatus>("/assistant"),
        api<Approval[]>("/assistant/approvals"),
      ]);
    setModels([...nextModels, ...providerModels]);
    setAssistantStatus(nextAssistant);
    setApprovals(nextApprovals);
    if (refreshJobs && idRef.current) {
      const selected = idRef.current,
        epoch = requestEpoch.current;
      const next = await chatApi.updates(selected, null);
      if (idRef.current === selected && requestEpoch.current === epoch)
        setChat(next.chat);
    }
  }, []);
  useEffect(() => {
    void refresh(false).catch((e) => setError(errorMessage(e)));
    return subscribeChanges((change) => {
      if (
        changed(change, [
          "text_model",
          "provider",
          "provider_connection",
          "assistant_settings",
          "approval",
          "settings",
        ])
      )
        void refresh(false).catch((e) => setError(errorMessage(e)));
    });
  }, [refresh]);
  useEffect(() => {
    let alive = true;
    const selected = chatId;
    requestEpoch.current++;
    bottomRef.current = true;
    setAtBottom(true);
    if (!selected) {
      setChat(null);
      setLoading(false);
      return;
    }
    // A conversation opened from the sidebar must not show the previous one meanwhile.
    setChat((current) => (current?.id === selected ? current : null));
    setLoading(true);
    let revision: string | undefined;
    let snapshot: Chat | null = null;
    let fetching = false,
      dirty = false;
    const fetchChat = async () => {
      if (fetching) {
        dirty = true;
        return;
      }
      fetching = true;
      const epoch = requestEpoch.current;
      try {
        const update = await chatApi.updates(selected, snapshot, revision);
        revision = update.revision;
        snapshot = update.chat;
        const next = snapshot;
        if (
          alive &&
          idRef.current === selected &&
          epoch === requestEpoch.current
        ) {
          setChat(next);
          setLoading(false);
        }
      } catch (e) {
        if (
          alive &&
          idRef.current === selected &&
          epoch === requestEpoch.current
        ) {
          setError(errorMessage(e));
          setLoading(false);
        }
      } finally {
        fetching = false;
        if (dirty && alive) {
          dirty = false;
          void fetchChat();
        }
      }
    };
    void fetchChat();
    const unsubscribe = subscribeChanges((change) => {
      if (changed(change, ["chat"], selected)) void fetchChat();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [chatId]);
  function setDrafts(
    update: (current: Record<string, string>) => Record<string, string>,
  ) {
    const next = update(draftsRef.current);
    draftsRef.current = next;
    setDraftState(next);
    try {
      // Save during the input event, before an immediate reload can discard effects.
      writeJsonPreference("servus.text.drafts", next);
    } catch {
      setError(
        t(
          "Browser draft storage is full. Copy your unsent text before leaving.",
        ),
      );
    }
  }
  useEffect(() => {
    const saveBeforeLeaving = () => {
      const input = composerRef.current;
      // Navigation may overtake the final React input update. Read the visible
      // draft, but never save an old composer after a selection/deletion change.
      if (!input || input.disabled || idRef.current !== chatId) return;
      try {
        writeJsonPreference("servus.text.drafts", {
          ...draftsRef.current,
          [chatId || "new"]: input.value,
        });
      } catch {
        // Input-time writes already report unavailable browser storage.
      }
    };
    window.addEventListener("pagehide", saveBeforeLeaving);
    return () => window.removeEventListener("pagehide", saveBeforeLeaving);
  }, [chatId]);
  useEffect(() => {
    if (bottomRef.current && contentRef.current)
      contentRef.current.scrollTop = contentRef.current.scrollHeight;
  }, [chat?.messages, loading]);
  function setDraft(value: string) {
    setDrafts((current) => ({ ...current, [chatId || "new"]: value }));
  }
  function chooseChat(id: string | null) {
    requestEpoch.current++;
    idRef.current = id;
    setChat(null);
    selectChat(id);
    setLoading(!!id);
    setError("");
    setAtBottom(true);
    bottomRef.current = true;
    if (!id) setLoading(false);
  }

  async function deleteChat(confirmation: string) {
    if (!chat) return;
    const deletedId = chat.id;
    const result = await api<{
      deleted: boolean;
      cleanup_pending: boolean;
      message?: string;
    }>(`/text/chats/${deletedId}`, { confirmation }, "DELETE");
    setDrafts((current) => {
      const next = { ...current };
      delete next[deletedId];
      return next;
    });
    attachments.clear(deletedId);
    chooseChat(null);
    setEditing(null);
    setDialog(null);
    await refresh().catch((e) => setError(errorMessage(e)));
    if (result.cleanup_pending)
      setError(result.message || t("Chat deleted; file cleanup is pending."));
  }

  async function saveChat(patch: Partial<Chat>) {
    if (!chat) return;
    const selected = chat.id;
    requestEpoch.current++;
    const updated = await chatApi.request(
      `/text/chats/${selected}`,
      patch,
      "PATCH",
    );
    requestEpoch.current++;
    if (idRef.current === selected) setChat(updated);
    await refresh();
  }
  async function chooseModel(id: string) {
    if (chat) await saveChat({ model_id: id });
    setPreferredModel(id);
    localStorage.setItem("servus.text.model", id);
  }
  async function send(draft = message) {
    const selected = models.find((m) => m.id === modelId);
    if (selected?.execution === "provider" && !selected.has_key) {
      setError(t("Add this API key again under Models, Cloud AI."));
      return;
    }
    if (
      (!draft.trim() &&
        !attachments.files.length &&
        !attachments.saved.length) ||
      !modelId ||
      reply ||
      busy ||
      loading ||
      chat?.archived
    )
      return;
    const key = chatId || "new";
    const files = [...attachments.files];
    const content =
      draft.trim() ||
      (files.length && files.every(isImage)
        ? t("What does this picture say?")
        : t("What is in this file?"));
    await perform(async () => {
      requestEpoch.current++;
      let selected = chatId;
      if (!selected) {
        const created = await chatApi.request("/text/chats", {
          model_id: modelId,
        });
        selected = created.id;
        idRef.current = selected;
        selectChat(selected);
        setChat(created);
        setDrafts((current) => ({
          ...current,
          [created.id]: current[key] || "",
          [key]: "",
        }));
        attachments.move(key, created.id);
      } else if (!chat?.model_id) {
        await api(`/text/chats/${selected}`, { model_id: modelId }, "PATCH");
      }
      const uploaded = await attachments.upload(selected, files);
      const updated = await chatApi.request(
        `/text/chats/${selected}/messages`,
        {
          content,
          ...uploaded,
          ...(readDocumentDraft(selected) || {}),
        },
      );
      requestEpoch.current++;
      if (idRef.current === selected) {
        setChat(updated);
        setLoading(false);
      }
      setDrafts((current) => ({ ...current, [key]: "", [selected]: "" }));
      attachments.clear(selected);
      bottomRef.current = true;
      setAtBottom(true);
      await refresh();
      composerRef.current?.focus();
    });
  }
  return {
    attachments,
    models,
    chat,
    chatId,
    setPreferredModel,
    jobs,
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
    importing,
    refresh,
    setDraft,
    chooseChat,
    perform,
    saveChat,
    deleteChat,
    chooseModel,
    send,
    onNavigate,
  };
}
export type ChatController = ReturnType<typeof useChatController>;
