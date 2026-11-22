import { serverText } from "../../shared/i18n/messages";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  FileText,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Upload,
  Square,
} from "lucide-react";
import { api, errorMessage } from "../../shared/api/client";
import { changed, subscribeChanges } from "../../shared/api/changes";
import { t } from "../../shared/i18n";
import { formatBytes } from "../../shared/lib/format";
import { DocumentPreview } from "./DocumentPreview";
import { DOCUMENT_ACCEPT, uploadDocument } from "./api";
import type {
  DocumentAsk,
  DocumentExcerpt,
  DocumentPreview as Preview,
  DocumentRecord,
} from "./types";
import "./documents.css";

export function DocumentsPanel({
  projectId,
  onAsk,
}: {
  projectId: string;
  onAsk?: DocumentAsk;
}) {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<DocumentExcerpt[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [shown, setShown] = useState(50);
  const input = useRef<HTMLInputElement>(null);
  const epoch = useRef(0);
  const uploads = useRef<AbortController | null>(null);
  const documentJobs = useRef(new Set<string>());
  documentJobs.current = new Set(
    documents.flatMap((item) => (item.job ? [item.job.id] : [])),
  );
  const selectedIds = selected.filter((id) =>
    documents.some((item) => item.id === id && item.status === "ready"),
  );
  const refresh = useCallback(
    async (current = epoch.current) => {
      const records = await api<DocumentRecord[]>(
        `/projects/${projectId}/documents`,
      );
      if (current === epoch.current) {
        setDocuments(records);
        setLoading(false);
      }
    },
    [projectId],
  );
  useEffect(() => {
    const current = ++epoch.current;
    setDocuments([]);
    setSelected([]);
    setPreview(null);
    setError("");
    setQuery("");
    setShown(50);
    setLoading(true);
    setBusy(false);
    const update = () =>
      void refresh(current).catch((error) => {
        if (current === epoch.current) {
          setError(errorMessage(error));
          setLoading(false);
        }
      });
    update();
    const unsubscribe = subscribeChanges((change) => {
      if (
        changed(change, ["document"]) ||
        change.records.some(
          ([kind, id]) => kind === "job" && documentJobs.current.has(id),
        )
      )
        update();
    });
    return () => {
      epoch.current++;
      uploads.current?.abort();
      unsubscribe();
    };
  }, [refresh]);
  useEffect(() => {
    const controller = new AbortController();
    if (!query.trim()) {
      setMatches([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      void api<{ excerpts: DocumentExcerpt[] }>(
        `/documents/search?project_id=${projectId}&q=${encodeURIComponent(query)}`,
        undefined,
        undefined,
        controller.signal,
      )
        .then((result) => {
          if (!controller.signal.aborted) setMatches(result.excerpts);
        })
        .catch((error) => {
          if (!controller.signal.aborted) setError(errorMessage(error));
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, query, documents]);
  async function importFiles(files: FileList | File[] | null) {
    if (!files?.length || busy) return;
    const current = epoch.current;
    const controller = new AbortController();
    uploads.current = controller;
    setBusy(true);
    setError("");
    try {
      if (files.length > 10)
        throw new Error(t("Import up to 10 files at a time."));
      for (const file of Array.from(files))
        await uploadDocument(projectId, file, controller.signal);
      await refresh(current);
    } catch (error) {
      if (!controller.signal.aborted && current === epoch.current)
        setError(errorMessage(error));
    } finally {
      if (current === epoch.current) {
        setBusy(false);
        if (input.current) input.current.value = "";
      }
    }
  }
  async function open(id: string) {
    const current = epoch.current;
    setError("");
    try {
      const value = await api<Preview>(`/documents/${id}`);
      if (current === epoch.current) setPreview(value);
    } catch (error) {
      if (current === epoch.current) setError(errorMessage(error));
    }
  }
  async function reindex(id: string) {
    const current = epoch.current;
    setError("");
    setPreview(null);
    try {
      await api(`/documents/${id}/reindex`, {});
      await refresh(current);
    } catch (error) {
      if (current === epoch.current) setError(errorMessage(error));
    }
  }
  async function cancel(id: string) {
    const current = epoch.current;
    try {
      await api(`/jobs/${id}/cancel`, {});
      await refresh(current);
    } catch (error) {
      if (current === epoch.current) setError(errorMessage(error));
    }
  }
  function toggle(id: string) {
    setSelected((values) =>
      values.includes(id)
        ? values.filter((value) => value !== id)
        : [...values, id],
    );
  }
  return (
    <section
      className="documents-panel"
      aria-label={t("Project files")}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node))
          setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        void importFiles(event.dataTransfer.files);
      }}
    >
      <header className="documents-heading">
        <div>
          <h2>{t("Files & knowledge")}</h2>
          <p>
            {t(
              "Add local files, find passages, then choose what your chat can read.",
            )}
          </p>
        </div>
        <button
          className="button primary"
          onClick={() => input.current?.click()}
          disabled={busy}
        >
          {busy ? <Loader2 className="spin" size={16} /> : <Plus size={16} />}{" "}
          {t("Add files")}
        </button>
      </header>
      <input
        ref={input}
        type="file"
        multiple
        accept={DOCUMENT_ACCEPT}
        onChange={(event) => void importFiles(event.target.files)}
        className="sr-only"
        tabIndex={-1}
        aria-label={t("Choose project documents")}
      />
      {(documents.length === 0 || dragging) && (
        <button
          className={`document-dropzone ${dragging ? "dragging" : ""}`}
          onClick={() => input.current?.click()}
          disabled={busy}
        >
          <Upload size={27} />
          <strong>{t("Drop files here or browse")}</strong>
          <span>
            {t("PDF, Word, spreadsheets, text and images · up to 20 MiB each")}
          </span>
        </button>
      )}
      <p className="field-hint">
        {t(
          "Files stay in this project. Chat only receives the sources you explicitly attach. Image and scanned-page text may need correction.",
        )}
      </p>
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      <div className="document-toolbar">
        <label className="document-search">
          <Search size={16} />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search inside these files")}
            aria-label={t("Search inside these files")}
          />
          {searching && <Loader2 size={15} className="spin" />}
        </label>
        {documents.length > 0 && (
          <button
            className="button secondary"
            onClick={() =>
              setSelected(
                selectedIds.length ===
                  documents.filter((item) => item.status === "ready").length
                  ? []
                  : documents
                      .filter((item) => item.status === "ready")
                      .map((item) => item.id),
              )
            }
          >
            {selectedIds.length
              ? t("Clear selection")
              : t("Select ready files")}
          </button>
        )}
      </div>
      {selectedIds.length > 0 && (
        <div className="document-selection">
          <strong>
            {t("{count} selected", { count: selectedIds.length })}
          </strong>
          {onAsk && (
            <>
              <button
                className="button primary"
                onClick={() => onAsk(selectedIds)}
              >
                <MessageSquare size={15} />
                {t("Ask about files")}
              </button>
              <button
                className="button secondary"
                onClick={() =>
                  onAsk(
                    selectedIds,
                    t(
                      "Summarize these documents. Cite the sources and flag missing information.",
                    ),
                  )
                }
              >
                {t("Summarize")}
              </button>
              <button
                className="button secondary"
                disabled={selectedIds.length < 2}
                onClick={() =>
                  onAsk(
                    selectedIds,
                    t(
                      "Compare these documents. Explain differences, cite the sources and mark anything uncertain.",
                    ),
                  )
                }
              >
                {t("Compare")}
              </button>
              <button
                className="button secondary"
                onClick={() =>
                  onAsk(
                    selectedIds,
                    t(
                      "Extract receipt or invoice fields into a table: supplier, date, currency, subtotal, tax and total. Cite each source and mark unclear or missing fields; do not invent them.",
                    ),
                  )
                }
              >
                {t("Extract receipt")}
              </button>
            </>
          )}
        </div>
      )}
      {query.trim() ? (
        <div className="document-search-results">
          {matches.map((match) => (
            <button
              key={match.citation}
              className="document-search-result"
              onClick={() => void open(match.document_id)}
            >
              <strong>{match.name}</strong>
              <span>{match.locator}</span>
              <p>{match.text.slice(0, 400)}</p>
              <small>{match.citation}</small>
            </button>
          ))}
          {!searching && matches.length === 0 && (
            <p className="field-hint">
              {t(
                "No matching passages. Try a word that appears in a ready document.",
              )}
            </p>
          )}
        </div>
      ) : (
        <div className="document-list">
          {documents.slice(0, shown).map((item) => (
            <article className="document-row" key={item.id}>
              <input
                type="checkbox"
                checked={selectedIds.includes(item.id)}
                onChange={() => toggle(item.id)}
                disabled={item.status !== "ready"}
                aria-label={t("Select {name}", { name: item.name })}
              />
              <FileText size={20} className="document-file-icon" />
              <div className="document-row-content">
                <button
                  className="document-name"
                  disabled={item.status !== "ready"}
                  onClick={() => void open(item.id)}
                >
                  {item.name}
                </button>
                <small>
                  {formatBytes(item.size_bytes)} ·{" "}
                  {item.status === "ready"
                    ? t("{count} excerpts", { count: item.chunk_count })
                    : item.status === "failed"
                      ? t("Needs attention")
                      : t("Reading file")}
                </small>
                {item.error && (
                  <p className="error-inline">{serverText(item.error)}</p>
                )}
              </div>
              {item.status === "indexing" || item.status === "queued" ? (
                <>
                  <Loader2
                    className="spin"
                    size={16}
                    aria-label={t("Reading file")}
                  />
                  {item.job && (
                    <button
                      className="icon-button"
                      title={t("Cancel indexing")}
                      aria-label={t("Cancel indexing")}
                      onClick={() => void cancel(item.job!.id)}
                    >
                      <Square size={15} />
                    </button>
                  )}
                </>
              ) : (
                <button
                  className="icon-button"
                  aria-label={t("Reindex {name}", { name: item.name })}
                  title={t("Reindex")}
                  onClick={() => void reindex(item.id)}
                >
                  <RefreshCw size={16} />
                </button>
              )}
            </article>
          ))}
          {documents.length > shown && (
            <button
              className="button secondary"
              onClick={() => setShown((value) => value + 50)}
            >
              {t("Show more")}
            </button>
          )}
        </div>
      )}
      <span className="sr-only" role="status">
        {loading
          ? t("Loading files")
          : busy
            ? t("Importing files")
            : t("{count} project files", { count: documents.length })}
      </span>
      {preview && (
        <DocumentPreview
          key={preview.id}
          document={preview}
          onClose={() => setPreview(null)}
          onAsk={
            onAsk
              ? (ids, question) => {
                  setPreview(null);
                  onAsk(ids, question);
                }
              : undefined
          }
          onReindex={() => void reindex(preview.id)}
        />
      )}
    </section>
  );
}
