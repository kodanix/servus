import { number, t } from "../../../shared/i18n";
import {
  Archive,
  Link2,
  MessageSquareText,
  Plus,
  Settings2,
  PanelLeftClose,
} from "lucide-react";

import type { ChatController } from "../useChatController";
import { useAdvancedFeatures } from "../../../shared/lib/advancedFeatures";
import { SearchField } from "../../../shared/ui/SearchField";
type Props = Pick<
  ChatController,
  | "chatId"
  | "query"
  | "setQuery"
  | "archived"
  | "setArchived"
  | "setRailOpen"
  | "setRailCollapsed"
  | "setDialog"
  | "busy"
  | "reply"
  | "visibleChats"
  | "chooseChat"
  | "newChat"
  | "nextCursor"
  | "chatTotal"
  | "listing"
  | "searching"
  | "loadMoreChats"
>;
export function ConversationList({
  chatId,
  query,
  setQuery,
  archived,
  setArchived,
  setRailOpen,
  setRailCollapsed,
  setDialog,
  busy,
  reply,
  visibleChats,
  chooseChat,
  newChat,
  nextCursor,
  chatTotal,
  listing,
  searching,
  loadMoreChats,
}: Props) {
  const advanced = useAdvancedFeatures();
  return (
    <>
      <aside className="chat-rail" aria-label={t("Conversations")}>
        <div className="chat-rail-heading">
          <h1>
            <MessageSquareText size={20} />
            {t("Chat")}
          </h1>
          <button
            className="icon-button chat-rail-close"
            aria-label={t("Close chats")}
            title={t("Hide conversations")}
            onClick={() => {
              setRailOpen(false);
              setRailCollapsed(true);
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLButtonElement>(".chat-menu-button")
                  ?.focus(),
              );
            }}
          >
            <PanelLeftClose size={18} />
          </button>
        </div>
        <button
          className="button primary new-chat-button"
          disabled={busy}
          onClick={() => void newChat()}
        >
          <Plus size={17} />
          {t("New chat")}
        </button>
        <SearchField
          className="chat-search"
          label={t("Search chats")}
          placeholder={t("Search conversations")}
          value={query}
          onChange={setQuery}
          busy={searching}
        />
        <div className="chat-list-heading">
          <span>
            {query.trim()
              ? t("Search results")
              : archived
                ? t("ARCHIVED CHATS")
                : t("YOUR CONVERSATIONS")}
          </span>
          <span aria-live="polite">{searching ? "" : number(chatTotal)}</span>
        </div>
        <div className="chat-list" aria-busy={searching}>
          {visibleChats.map((c) => (
            <button
              key={c.id}
              className={`chat-list-item ${c.id === chatId ? "active" : ""}`}
              onClick={() => chooseChat(c.id)}
            >
              <MessageSquareText size={15} />
              <div>
                <strong>{c.title}</strong>
                <p>{c.preview || t("Start a conversation")}</p>
              </div>
              {c.active && <span className="chat-active-dot" />}
              {c.context_chat_ids.length > 0 && (
                <Link2 size={12} aria-label={t("Has shared context")} />
              )}
            </button>
          ))}
          {!visibleChats.length && !searching && (
            <p className="chat-list-empty">
              {query
                ? t("No matching chats.")
                : archived
                  ? t("No archived conversations.")
                  : t("Your conversations will appear here.")}
            </p>
          )}
          {nextCursor && (
            <button
              className="button secondary"
              disabled={listing || searching}
              onClick={() => void loadMoreChats()}
            >
              {listing ? t("Loading…") : t("Load more conversations")}
            </button>
          )}
        </div>
        <div className="chat-rail-footer">
          {advanced && (
            <button
              disabled={!!reply || busy}
              onClick={() => setDialog("profiles")}
            >
              <Settings2 size={15} />
              {t("Model profiles")}
            </button>
          )}
          <button
            onClick={() => {
              setArchived(!archived);
              setQuery("");
            }}
          >
            <Archive size={15} />
            {archived ? t("Back to active chats") : t("Archived chats")}
          </button>
        </div>
      </aside>
    </>
  );
}
