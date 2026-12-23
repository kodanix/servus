import { useEffect, useRef, useState } from "react";
import { Search, ArrowRight } from "lucide-react";
import { api, errorMessage } from "../../shared/api/client";
import { Modal } from "../../shared/ui/Modal";
import { t } from "../../shared/i18n";
import "./command-palette.css";

export type SearchTarget = {
  id: string;
  name: string;
  kind: string;
  page: string;
  project_id?: string;
};
export function CommandPalette({
  onOpen,
}: {
  onOpen: (target: SearchTarget) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<SearchTarget[]>([]);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const commands = [
    { id: "text", name: t("Open Chat"), page: "text", kind: "page" },
    {
      id: "tasks",
      name: t("Start a task"),
      page: "tasks",
      kind: "page",
    },
    {
      id: "projects",
      name: t("Create something"),
      page: "projects",
      kind: "page",
    },
    { id: "files", name: t("Open Files"), page: "files", kind: "page" },
    { id: "models", name: t("Find a model"), page: "models", kind: "page" },
    {
      id: "automation",
      name: t("Open Automations"),
      page: "automation",
      kind: "page",
    },
    {
      id: "voice",
      name: t("Voice settings"),
      page: "settings",
      kind: "setting",
    },
    {
      id: "general",
      name: t("Language and appearance"),
      page: "settings",
      kind: "setting",
    },
    {
      id: "memory",
      name: t("What Servus remembers"),
      page: "settings",
      kind: "setting",
    },
    {
      id: "folders",
      name: t("Shared folders"),
      page: "settings",
      kind: "setting",
    },
    {
      id: "performance",
      name: t("Computer usage"),
      page: "settings",
      kind: "setting",
    },
    {
      id: "storage",
      name: t("Backup and storage"),
      page: "settings",
      kind: "setting",
    },
    {
      id: "about",
      name: t("Check for updates"),
      page: "settings",
      kind: "setting",
    },
  ];
  const rows = [
    ...commands.filter((item) =>
      item.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    ),
    ...found,
  ];
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((old) => !old);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (open) {
      setQuery("");
      setFound([]);
      setSelected(0);
      requestAnimationFrame(() => input.current?.focus());
    }
  }, [open]);
  useEffect(() => {
    setSelected(0);
    setError("");
    const controller = new AbortController();
    if (!open || query.trim().length < 2) {
      setFound([]);
      return;
    }
    const timer = setTimeout(() => {
      void api<SearchTarget[]>(
        `/search?q=${encodeURIComponent(query)}`,
        undefined,
        undefined,
        controller.signal,
      )
        .then(setFound)
        .catch((e) => {
          if (!controller.signal.aborted) setError(errorMessage(e));
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);
  function choose(row: SearchTarget) {
    setOpen(false);
    onOpen(row);
  }
  return (
    <>
      <button
        className="workspace-search"
        onClick={() => setOpen(true)}
        aria-label={t("Search workspace")}
        aria-keyshortcuts="Control+K"
        title={t("Search everything (Ctrl+K)")}
      >
        <Search size={18} />
      </button>
      {open && (
        <Modal title={t("Search workspace")} onClose={() => setOpen(false)}>
          <div className="command-palette">
            <input
              ref={input}
              value={query}
              placeholder={t("Chats, projects, documents, tasks or settings…")}
              aria-label={t("Search workspace")}
              role="combobox"
              aria-expanded="true"
              aria-controls="workspace-search-results"
              aria-activedescendant={
                rows[selected] ? `command-${selected}` : undefined
              }
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const next =
                    (selected +
                      (e.key === "ArrowDown" ? 1 : -1) +
                      rows.length) %
                    Math.max(1, rows.length);
                  setSelected(next);
                  document
                    .getElementById(`command-${next}`)
                    ?.scrollIntoView({ block: "nearest" });
                }
                if (e.key === "Enter" && rows[selected]) {
                  e.preventDefault();
                  choose(rows[selected]);
                }
              }}
            />
            <div
              id="workspace-search-results"
              role="listbox"
              aria-label={t("Search results")}
            >
              {rows.map((row, i) => (
                <button
                  id={`command-${i}`}
                  key={`${row.kind}-${row.id}`}
                  role="option"
                  aria-selected={i === selected}
                  onMouseMove={() => setSelected(i)}
                  onClick={() => choose(row)}
                >
                  <span>
                    <strong>{row.name}</strong>
                    <small>{t(row.kind)}</small>
                  </span>
                  <ArrowRight size={15} />
                </button>
              ))}
            </div>
            {!rows.length && <p>{t("No matching items")}</p>}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <p className="field-hint">
              {t("Use arrow keys and Enter. Escape closes search.")}
            </p>
          </div>
        </Modal>
      )}
    </>
  );
}
