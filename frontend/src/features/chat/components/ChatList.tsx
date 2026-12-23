import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Ellipsis,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { api } from "../../../shared/api/client";
import { t } from "../../../shared/i18n";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog";
import { Menu } from "../../../shared/ui/Menu";
import { SearchField } from "../../../shared/ui/SearchField";
import { chatApi } from "../api";
import { selectChat, useSelectedChat } from "../selectedChat";
import type { ChatSummary } from "../types";
import type { ChatListState } from "../useChatList";
import { RenameChatDialog } from "./RenameChatDialog";
import "./chat-list.css";

const DAY = 24 * 60 * 60 * 1000;

function group(updated: string) {
  const midnight = new Date().setHours(0, 0, 0, 0);
  const at = new Date(updated).getTime();
  return at >= midnight
    ? t("Today")
    : at >= midnight - DAY
      ? t("Yesterday")
      : at >= midnight - 7 * DAY
        ? t("This week")
        : t("Earlier");
}

/** The conversations below the main navigation. They stay in reach on every page. */
export function ChatList({
  list,
  active,
  onOpen,
}: {
  list: ChatListState;
  /** Whether the chat page is showing, so its conversation is marked. */
  active: boolean;
  onOpen: () => void;
}) {
  const selected = useSelectedChat();
  const [renaming, setRenaming] = useState<ChatSummary | null>(null);
  const [deleting, setDeleting] = useState<ChatSummary | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const { chats, query, archived } = list;
  const groups = useMemo(() => {
    const found = new Map<string, ChatSummary[]>();
    for (const chat of chats) {
      const name = query.trim() ? t("Search results") : group(chat.updated_at);
      found.set(name, [...(found.get(name) || []), chat]);
    }
    return [...found];
  }, [chats, query]);
  async function change(chat: ChatSummary, patch: Record<string, unknown>) {
    try {
      await chatApi.request(`/text/chats/${chat.id}`, patch, "PATCH");
      if (patch.archived && chat.id === selected) selectChat(null);
      await list.refresh();
    } catch (error) {
      list.setError(error instanceof Error ? error.message : String(error));
    }
  }
  return (
    <section className="chat-list-section" aria-label={t("Conversations")}>
      <div className="chat-list-heading">
        {archived ? (
          <button
            className="chat-list-back"
            onClick={() => list.setArchived(false)}
          >
            <ArrowLeft size={15} />
            {t("Archived chats")}
          </button>
        ) : (
          <h2>{t("Chats")}</h2>
        )}
        <Menu
          className="icon-button"
          label={t("Chat list options")}
          items={[
            {
              label: t("Search chats"),
              icon: <Search />,
              onSelect: () => setSearchOpen(true),
            },
            {
              label: archived ? t("Back to active chats") : t("Archived chats"),
              icon: <Archive />,
              onSelect: () => {
                list.setQuery("");
                list.setArchived(!archived);
              },
            },
          ]}
        >
          <Ellipsis size={17} />
        </Menu>
        <button
          className="icon-button"
          aria-label={t("Start another chat")}
          title={t("New chat")}
          onClick={() => void list.startChat().then(onOpen)}
        >
          <Plus size={17} />
        </button>
      </div>
      {(searchOpen || query) && (
        <SearchField
          className="chat-search"
          label={t("Search chats")}
          placeholder={t("Search conversations")}
          value={query}
          onChange={list.setQuery}
          autoFocus={searchOpen}
          onKeyDown={(event) => {
            if (event.key === "Escape") setSearchOpen(false);
          }}
          busy={list.searching}
        />
      )}
      <div className="chat-list" aria-busy={list.searching}>
        {groups.map(([name, items]) => (
          <div key={name} className="chat-list-group">
            <h3>{name}</h3>
            {items.map((chat) => (
              <div
                key={chat.id}
                className="chat-list-row"
                data-active={(active && chat.id === selected) || undefined}
              >
                <button
                  className="chat-list-item"
                  aria-current={
                    active && chat.id === selected ? "page" : undefined
                  }
                  title={chat.title}
                  onClick={() => {
                    selectChat(chat.id);
                    onOpen();
                  }}
                >
                  <span>{chat.title}</span>
                  {chat.active && (
                    <i className="chat-active-dot" title={t("Answering")} />
                  )}
                </button>
                <Menu
                  className="icon-button chat-list-menu"
                  label={t("Options for {value0}", { value0: chat.title })}
                  items={[
                    {
                      label: t("Rename"),
                      icon: <Pencil />,
                      disabled: chat.active,
                      onSelect: () => setRenaming(chat),
                    },
                    {
                      label: chat.archived ? t("Restore") : t("Archive"),
                      icon: chat.archived ? <ArchiveRestore /> : <Archive />,
                      disabled: chat.active,
                      onSelect: () =>
                        void change(chat, { archived: !chat.archived }),
                    },
                    {
                      label: t("Delete"),
                      icon: <Trash2 />,
                      danger: true,
                      disabled: chat.active,
                      onSelect: () => setDeleting(chat),
                    },
                  ]}
                >
                  <Ellipsis size={16} />
                </Menu>
              </div>
            ))}
          </div>
        ))}
        {!chats.length && !list.searching && (
          <p className="chat-list-empty">
            {query
              ? t("No matching chats.")
              : archived
                ? t("No archived conversations.")
                : t("Your conversations will appear here.")}
          </p>
        )}
        {list.nextCursor && (
          <button
            className="text-button"
            disabled={list.listing || list.searching}
            onClick={() => void list.loadMore()}
          >
            {list.listing ? t("Loading…") : t("Show older chats")}
          </button>
        )}
        {list.error && (
          <p className="error-inline" role="alert">
            {list.error}
          </p>
        )}
      </div>
      {renaming && (
        <RenameChatDialog
          chat={renaming}
          onSave={(patch) => change(renaming, patch)}
          onClose={() => setRenaming(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={t("Delete this chat?")}
          action={t("Delete chat")}
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await api(
              `/text/chats/${deleting.id}`,
              { confirmation: deleting.title },
              "DELETE",
            );
            if (deleting.id === selected) selectChat(null);
            await list.refresh();
          }}
        >
          <p>
            {t(
              "“{name}” and its messages will be gone for good. Files, pictures and models you made stay.",
              { name: deleting.title },
            )}
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}
