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
import { useImageDrafts } from "./useImageDrafts";
import { readDocumentDraft } from "./documentDraft";

import { api, errorMessage } from "../../shared/api/client";

import { type WorkspaceTarget } from "./AssistantTools";
import type { Approval, AssistantStatus } from "./types";
import {
  activeReply,
  type Chat,
  type ChatSummary,
  type TextModel,
} from "./types";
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
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [chat, setChat] = useState<Chat | null>(null);
  const [chatId, setChatId] = useState<string | null>(() =>
    localStorage.getItem("servus.chat"),
  );
  const [preferredModel, setPreferredModel] = useState(
    () => localStorage.getItem("servus.text.model") || "",
  );
  const { data: jobs } = useJobs();
  const [drafts, setDraftState] = useState(savedDrafts);
  const draftsRef = useRef(drafts);
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(false);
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
  const {
    images,
    addImages,
    removeImage,
    moveImages,
    clearImages,
    uploadImages,
  } = useImageDrafts(chatId || "new", setError);
  const reply = activeReply(chat);
  const modelId =
    chat?.model_id ||
    (models.some((m) => m.id === preferredModel)
      ? preferredModel
      : assistantStatus?.default_model_id || models[0]?.id) ||
    "";
  const visibleChats = chats;
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [chatTotal, setChatTotal] = useState(0);
  const [listing, setListing] = useState(false);
  const [searching, setSearching] = useState(false);
  const listEpoch = useRef(0);
  const loadedPages = useRef(1);
  const listFilter = useRef({ query, archived });
  listFilter.current = { query, archived };
  const refreshSummaries = useCallback(async () => {
    const epoch = ++listEpoch.current;
    const filter = listFilter.current;
    try {
      let page = await chatApi.page(filter.query, filter.archived);
      const items = [...page.items];
      for (
        let count = 1;
        count < loadedPages.current && page.next_cursor;
        count++
      ) {
        page = await chatApi.page(
          filter.query,
          filter.archived,
          page.next_cursor,
        );
        items.push(
          ...page.items.filter(
            (item) => !items.some((old) => old.id === item.id),
          ),
        );
      }
      if (
        epoch !== listEpoch.current ||
        filter.query !== listFilter.current.query ||
        filter.archived !== listFilter.current.archived
      )
        return;
      setChats(items);
      setNextCursor(page.next_cursor);
      setChatTotal(page.total);
    } catch (error) {
      if (epoch === listEpoch.current) throw error;
    } finally {
      if (epoch === listEpoch.current) setSearching(false);
    }
  }, []);
  async function loadMoreChats() {
    if (!nextCursor || listing || searching) return;
    setListing(true);
    const epoch = listEpoch.current;
    try {
      const page = await chatApi.page(query, archived, nextCursor);
      if (epoch === listEpoch.current) {
        loadedPages.current++;
        setChats((current) => [
          ...current,
          ...page.items.filter(
            (item) => !current.some((old) => old.id === item.id),
          ),
        ]);
        setNextCursor(page.next_cursor);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setListing(false);
    }
  }
  useEffect(() => {
    ++listEpoch.current;
    loadedPages.current = 1;
    setSearching(true);
    const timer = setTimeout(() => {
      void refreshSummaries().catch((e) => setError(errorMessage(e)));
    }, 180);
    return () => clearTimeout(timer);
  }, [query, archived, refreshSummaries]);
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
    await refreshSummaries();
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
      else if (changed(change, ["chat"]))
        void refreshSummaries().catch((e) => setError(errorMessage(e)));
    });
  }, [refresh, refreshSummaries]);
  useEffect(() => {
    let alive = true;
    const selected = chatId;
    if (!selected) {
      setChat(null);
      setLoading(false);
      return;
    }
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
  useEffect(() => {
    if (chatId) localStorage.setItem("servus.chat", chatId);
    else localStorage.removeItem("servus.chat");
  }, [chatId]);
  function setDraft(value: string) {
    setDrafts((current) => ({ ...current, [chatId || "new"]: value }));
  }
  function chooseChat(id: string | null) {
    requestEpoch.current++;
    idRef.current = id;
    setChat(null);
    setChatId(id);
    setLoading(!!id);
    setRailOpen(false);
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
    clearImages(deletedId);
    chooseChat(null);
    setEditing(null);
    setDialog(null);
    setChats((current) => current.filter((item) => item.id !== deletedId));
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
      setError(
        t("Reconnect this API key in Models > Providers before sending."),
      );
      return;
    }
    if (
      (!draft.trim() && !images.length) ||
      !modelId ||
      reply ||
      busy ||
      loading ||
      chat?.archived
    )
      return;
    const key = chatId || "new";
    const content = draft.trim() || "Read the text in these screenshots.";
    const files = [...images];
    await perform(async () => {
      requestEpoch.current++;
      let selected = chatId;
      if (!selected) {
        const created = await chatApi.request("/text/chats", {
          model_id: modelId,
        });
        selected = created.id;
        idRef.current = selected;
        setChatId(selected);
        setChat(created);
        setDrafts((current) => ({
          ...current,
          [created.id]: current[key] || "",
          [key]: "",
        }));
        moveImages(key, created.id);
      } else if (!chat?.model_id) {
        await api(`/text/chats/${selected}`, { model_id: modelId }, "PATCH");
      }
      const attachment_ids = await uploadImages(selected, files);
      const updated = await chatApi.request(
        `/text/chats/${selected}/messages`,
        {
          content,
          attachment_ids,
          ...(readDocumentDraft(selected) || {}),
        },
      );
      requestEpoch.current++;
      if (idRef.current === selected) {
        setChat(updated);
        setLoading(false);
      }
      setDrafts((current) => ({ ...current, [key]: "", [selected]: "" }));
      clearImages(selected);
      bottomRef.current = true;
      setAtBottom(true);
      await refresh();
      composerRef.current?.focus();
    });
  }
  async function newChat() {
    await perform(async () => {
      const created = await chatApi.request("/text/chats", {
        model_id: modelId || null,
      });
      chooseChat(created.id);
      setChat(created);
      await refresh();
    });
  }
  async function toggleAssistant() {
    await perform(async () => {
      const enabled = !(chat?.assistant_enabled ?? true);
      const selectedModel =
        enabled && !models.find((m) => m.id === modelId)?.execution
          ? assistantStatus?.default_model_id || modelId
          : modelId;
      if (!selectedModel) {
        await api("/assistant/setup", {});
        await refresh();
        return;
      }
      if (chat)
        await saveChat({
          assistant_enabled: enabled,
          ...(enabled ? { model_id: selectedModel } : {}),
        });
      else {
        const created = await chatApi.request("/text/chats", {
          model_id: selectedModel,
          assistant_enabled: enabled,
        });
        chooseChat(created.id);
        setChat(created);
        await refresh();
      }
    });
  }
  return {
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
    onNavigate,
  };
}
export type ChatController = ReturnType<typeof useChatController>;
