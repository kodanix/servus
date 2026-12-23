import { useCallback, useEffect, useRef, useState } from "react";
import { changed, subscribeChanges } from "../../shared/api/changes";
import { errorMessage } from "../../shared/api/client";
import { readPreference } from "../../shared/lib/preferences";
import { chatApi } from "./api";
import { selectChat } from "./selectedChat";
import type { ChatSummary } from "./types";

/** The conversations in the sidebar: searching, archive, paging and live updates. */
export function useChatList() {
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [listing, setListing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const epoch = useRef(0);
  const pages = useRef(1);
  const filter = useRef({ query, archived });
  filter.current = { query, archived };
  const refresh = useCallback(async () => {
    const current = ++epoch.current;
    const { query, archived } = filter.current;
    try {
      let page = await chatApi.page(query, archived);
      const items = [...page.items];
      for (let count = 1; count < pages.current && page.next_cursor; count++) {
        page = await chatApi.page(query, archived, page.next_cursor);
        items.push(
          ...page.items.filter(
            (item) => !items.some((old) => old.id === item.id),
          ),
        );
      }
      if (current !== epoch.current) return;
      setChats(items);
      setNextCursor(page.next_cursor);
      setTotal(page.total);
      setError("");
    } catch (e) {
      if (current === epoch.current) setError(errorMessage(e));
    } finally {
      if (current === epoch.current) setSearching(false);
    }
  }, []);
  useEffect(() => {
    ++epoch.current;
    pages.current = 1;
    setSearching(true);
    const timer = setTimeout(() => void refresh(), 180);
    return () => clearTimeout(timer);
  }, [query, archived, refresh]);
  useEffect(
    () =>
      subscribeChanges((change) => {
        if (changed(change, ["chat"])) void refresh();
      }),
    [refresh],
  );
  async function loadMore() {
    if (!nextCursor || listing || searching) return;
    setListing(true);
    const current = epoch.current;
    try {
      const page = await chatApi.page(query, archived, nextCursor);
      if (current === epoch.current) {
        pages.current++;
        setChats((old) => [
          ...old,
          ...page.items.filter(
            (item) => !old.some((known) => known.id === item.id),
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
  /** Opens an untouched conversation if there is one, so empty ones never pile up. */
  async function startChat() {
    const blank = chats.find(
      (chat) =>
        !chat.message_count &&
        !chat.archived &&
        !chat.active &&
        chat.title === "New chat",
    );
    if (blank && !archived) {
      selectChat(blank.id);
      return;
    }
    const model = readPreference("servus.text.model");
    const created = await chatApi
      .request("/text/chats", { model_id: model || null })
      // The model used last may be gone. Servus then picks the best one left.
      .catch(() => chatApi.request("/text/chats", { model_id: null }));
    setArchived(false);
    selectChat(created.id);
    await refresh();
  }
  return {
    chats,
    query,
    setQuery,
    archived,
    setArchived,
    nextCursor,
    total,
    listing,
    searching,
    error,
    setError,
    refresh,
    loadMore,
    startChat,
  };
}
export type ChatListState = ReturnType<typeof useChatList>;
