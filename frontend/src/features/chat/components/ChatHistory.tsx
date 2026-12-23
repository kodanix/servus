import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, ChevronUp } from "lucide-react";
import { number, t } from "../../../shared/i18n";
import { SearchField } from "../../../shared/ui/SearchField";
import type { Message } from "../types";

type Props = {
  messages: Message[];
  scrollRef: RefObject<HTMLDivElement | null>;
  bottomRef: RefObject<boolean>;
  renderMessage: (message: Message) => ReactNode;
  children?: ReactNode;
};

export function ChatHistory({
  messages,
  scrollRef,
  bottomRef,
  renderMessage,
  children,
}: Props) {
  const virtual = messages.length > 80;
  const [query, setQuery] = useState("");
  const [match, setMatch] = useState(-1);
  const [scrollMargin, setScrollMargin] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const bottomFrame = useRef<number | null>(null);
  const jumpFrame = useRef<number | null>(null);
  const jumpSequence = useRef(0);
  const matches = useMemo(
    () =>
      query.trim()
        ? messages.flatMap((m, i) =>
            m.content
              .toLocaleLowerCase()
              .includes(query.trim().toLocaleLowerCase())
              ? [i]
              : [],
          )
        : [],
    [messages, query],
  );
  const followBottom = useCallback(() => {
    if (bottomFrame.current !== null) cancelAnimationFrame(bottomFrame.current);
    bottomFrame.current = requestAnimationFrame(() => {
      bottomFrame.current = null;
      if (bottomRef.current && scrollRef.current)
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    });
  }, [bottomRef, scrollRef]);
  const list = useVirtualizer({
    count: virtual ? messages.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 240,
    getItemKey: (index) => messages[index].id,
    overscan: 5,
    scrollMargin,
    paddingEnd: 16,
    onChange: (_instance, sync) => {
      if (!sync && bottomRef.current && scrollRef.current) {
        followBottom();
      }
    },
  });
  list.shouldAdjustScrollPositionOnItemSizeChange = (item) =>
    !bottomRef.current && item.end <= (scrollRef.current?.scrollTop ?? 0);
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!virtual || !scroll || !rootRef.current || !listRef.current) return;
    const measure = () => {
      if (!listRef.current) return;
      const offset =
        listRef.current.getBoundingClientRect().top -
        scroll.getBoundingClientRect().top +
        scroll.scrollTop -
        scroll.clientTop;
      setScrollMargin((current) =>
        Math.abs(current - offset) < 0.5 ? current : offset,
      );
      if (bottomRef.current) followBottom();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(rootRef.current);
    observer.observe(scroll);
    if (toolbarRef.current) observer.observe(toolbarRef.current);
    return () => observer.disconnect();
  }, [virtual, scrollRef, bottomRef, followBottom]);
  useLayoutEffect(() => {
    if (virtual && bottomRef.current) followBottom();
  }, [virtual, messages, scrollMargin, bottomRef, followBottom]);
  useLayoutEffect(
    () => () => {
      if (bottomFrame.current !== null)
        cancelAnimationFrame(bottomFrame.current);
      if (jumpFrame.current !== null) cancelAnimationFrame(jumpFrame.current);
    },
    [],
  );
  // The newest match shows up while the word is still being typed.
  const jumpRef = useRef(() => {});
  jumpRef.current = () => {
    if (match < 0) jump(-1);
  };
  useEffect(() => {
    if (!query.trim()) return;
    const timer = window.setTimeout(() => jumpRef.current(), 300);
    return () => clearTimeout(timer);
  }, [query]);
  function jump(position: number) {
    if (!matches.length) return;
    const selected = (position + matches.length) % matches.length;
    setMatch(selected);
    bottomRef.current = false;
    if (virtual) {
      if (jumpFrame.current !== null) cancelAnimationFrame(jumpFrame.current);
      const sequence = ++jumpSequence.current;
      let attempts = 0,
        stable = 0;
      const align = () => {
        if (sequence !== jumpSequence.current || !scrollRef.current) return;
        const offset = list.getOffsetForIndex(matches[selected], "center")?.[0];
        if (offset === undefined) return;
        stable =
          Math.abs(scrollRef.current.scrollTop - offset) < 1 ? stable + 1 : 0;
        list.scrollToOffset(offset);
        // Measurements can change after mounting a distant row. A new search cancels this correction.
        if (++attempts < 12 && stable < 3)
          jumpFrame.current = requestAnimationFrame(align);
        else jumpFrame.current = null;
      };
      align();
    } else
      rootRef.current
        ?.querySelector(`[data-message-index="${matches[selected]}"]`)
        ?.scrollIntoView({ block: "center" });
  }
  return (
    <div
      className="chat-transcript"
      ref={rootRef}
      data-virtual={virtual || undefined}
    >
      {messages.length > 12 && (
        <div className="history-search" ref={toolbarRef}>
          <SearchField
            label={t("Search this conversation")}
            placeholder={t("Find in this chat")}
            value={query}
            onChange={(value) => {
              setQuery(value);
              setMatch(-1);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                jump(e.shiftKey ? (match < 0 ? -1 : match - 1) : match + 1);
              }
            }}
          >
            {query && (
              <>
                <span aria-live="polite">
                  {matches.length
                    ? match < 0
                      ? t("Matches: {count}", { count: matches.length })
                      : `${number(Math.min(match + 1, matches.length))} / ${number(matches.length)}`
                    : t("No matches")}
                </span>
                <button
                  className="icon-button"
                  aria-label={t("Previous match")}
                  disabled={!matches.length}
                  onClick={() => jump(match < 0 ? -1 : match - 1)}
                >
                  <ChevronUp size={15} />
                </button>
                <button
                  className="icon-button"
                  aria-label={t("Next match")}
                  disabled={!matches.length}
                  onClick={() => jump(match + 1)}
                >
                  <ChevronDown size={15} />
                </button>
              </>
            )}
          </SearchField>
        </div>
      )}
      {virtual ? (
        <div
          ref={listRef}
          className="virtual-history"
          style={{ height: list.getTotalSize() }}
        >
          {list.getVirtualItems().map((item) => (
            <div
              key={item.key}
              data-index={item.index}
              data-message-index={item.index}
              ref={list.measureElement}
              className={`virtual-message ${matches[match] === item.index ? "history-match" : ""}`}
              style={{
                transform: `translateY(${item.start - scrollMargin}px)`,
              }}
            >
              {renderMessage(messages[item.index])}
            </div>
          ))}
        </div>
      ) : (
        messages.map((message, index) => (
          <div
            key={message.id}
            data-message-index={index}
            className={matches[match] === index ? "history-match" : undefined}
          >
            {renderMessage(message)}
          </div>
        ))
      )}
      {children}
    </div>
  );
}
