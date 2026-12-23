import { useLayoutEffect, useRef, type ReactNode } from "react";

export type TabItem<Id extends string> = {
  id: Id;
  label: string;
  icon?: ReactNode;
  count?: number;
};

/** Tabs with one marker that slides to the chosen place. Arrow keys move between them. */
export function Tabs<Id extends string>({
  label,
  items,
  value,
  onChange,
  idPrefix,
  disabled,
}: {
  label: string;
  items: readonly TabItem<Id>[];
  value: Id;
  onChange: (id: Id) => void;
  /** Panels use `${idPrefix}-panel-${id}` and refer to `${idPrefix}-tab-${id}`. */
  idPrefix: string;
  disabled?: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const tab = list.current?.querySelector<HTMLElement>(
        '[aria-selected="true"]',
      );
      if (!tab || !marker.current) return;
      marker.current.style.width = `${tab.offsetWidth}px`;
      marker.current.style.transform = `translateX(${tab.offsetLeft}px)`;
    };
    place();
    const observer = new ResizeObserver(place);
    if (list.current) observer.observe(list.current);
    return () => observer.disconnect();
  }, [value, items]);
  return (
    <div className="tabs" role="tablist" aria-label={label} ref={list}>
      {items.map((item, index) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          id={`${idPrefix}-tab-${item.id}`}
          aria-selected={value === item.id}
          aria-controls={`${idPrefix}-panel-${item.id}`}
          tabIndex={value === item.id ? 0 : -1}
          disabled={disabled}
          onClick={() => onChange(item.id)}
          onKeyDown={(event) => {
            const step =
              event.key === "ArrowRight"
                ? 1
                : event.key === "ArrowLeft"
                  ? -1
                  : 0;
            const last = items.length - 1;
            const target =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? last
                  : (index +
                      (document.dir === "rtl" ? -step : step) +
                      items.length) %
                    items.length;
            if (!step && event.key !== "Home" && event.key !== "End") return;
            event.preventDefault();
            onChange(items[target].id);
            (list.current?.children[target] as HTMLElement)?.focus();
          }}
        >
          {item.icon}
          {item.label}
          {item.count !== undefined && <span>{item.count}</span>}
        </button>
      ))}
      <span className="tabs-marker" ref={marker} aria-hidden="true" />
    </div>
  );
}
