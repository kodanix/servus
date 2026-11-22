import { useEffect, useRef, useState } from "react";

/** Selection belongs to the current filtered view; background refreshes only prune missing items. */
export function useSelection<T extends { id: string }>(
  items: T[],
  scope: string,
) {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const identity = items.map((item) => item.id).join(",");
  useEffect(() => {
    setSelected(new Set());
    anchor.current = null;
  }, [scope]);
  useEffect(() => {
    const ids = new Set(identity.split(","));
    setSelected((previous) =>
      [...previous].every((id) => ids.has(id))
        ? previous
        : new Set([...previous].filter((id) => ids.has(id))),
    );
  }, [identity]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !document.querySelector(
          'dialog[open], [aria-label="Bulk actions"][aria-busy="true"]',
        )
      ) {
        setSelecting(false);
        setSelected(new Set());
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  function toggle(id: string, range = false) {
    const ids = items.map((item) => item.id),
      start = ids.indexOf(anchor.current || ""),
      end = ids.indexOf(id);
    setSelected((previous) => {
      const next = new Set(previous),
        add = !next.has(id);
      const targets =
        range && start >= 0
          ? ids.slice(Math.min(start, end), Math.max(start, end) + 1)
          : [id];
      for (const target of targets) {
        if (add && next.size < 500) next.add(target);
        else if (!add) next.delete(target);
      }
      return next;
    });
    anchor.current = id;
  }
  return {
    selecting,
    selected,
    items: items.filter((item) => selected.has(item.id)),
    toggle,
    start: () => setSelecting(true),
    finish: () => {
      setSelecting(false);
      setSelected(new Set());
    },
    clear: () => setSelected(new Set()),
    all: () => setSelected(new Set(items.slice(0, 500).map((item) => item.id))),
    remove: (ids: string[]) =>
      setSelected(
        (previous) => new Set([...previous].filter((id) => !ids.includes(id))),
      ),
  };
}
