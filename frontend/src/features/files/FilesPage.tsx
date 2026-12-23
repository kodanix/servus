import {
  Download,
  Ellipsis,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  MessageCircle,
  Pencil,
  Presentation,
  SquareArrowOutUpRight,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { changed, subscribeChanges } from "../../shared/api/changes";
import { errorMessage } from "../../shared/api/client";
import { imageUrl, type Output } from "../../shared/api/types";
import { getLocale, t } from "../../shared/i18n";
import { formatBytes } from "../../shared/lib/format";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { EmptyState } from "../../shared/ui/EmptyState";
import { Menu } from "../../shared/ui/Menu";
import { Modal } from "../../shared/ui/Modal";
import { PageHeader } from "../../shared/ui/PageHeader";
import { SearchField } from "../../shared/ui/SearchField";
import { Tabs } from "../../shared/ui/Tabs";
import { startChatWith } from "../chat/startChatWith";
import { FILE_TYPES, filesApi, type FileRecord } from "./api";
import { FileIcon, fileKindLabel } from "./FileIcon";
import { FilePreview } from "./FilePreview";
import "./files.css";

type View = "all" | "spreadsheet" | "document" | "picture" | "audio";

/** Everything Servus made and everything the person added, in one place. */
export function FilesPage({ onChat }: { onChat: () => void }) {
  const [files, setFiles] = useState<FileRecord[] | null>(null);
  const [pictures, setPictures] = useState<Output[]>([]);
  const [view, setView] = useState<View>("all");
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState<FileRecord | null>(null);
  const [picture, setPicture] = useState<Output | null>(null);
  const [renaming, setRenaming] = useState<FileRecord | null>(null);
  const [deleting, setDeleting] = useState<FileRecord | null>(null);
  const [clearing, setClearing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => {
    try {
      const [nextFiles, nextPictures] = await Promise.all([
        filesApi.list(),
        filesApi.pictures(),
      ]);
      setFiles(nextFiles);
      setPictures(nextPictures);
    } catch (e) {
      setFiles((current) => current || []);
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void load();
    return subscribeChanges((change) => {
      if (changed(change, ["file", "output"])) void load();
    });
  }, [load]);
  async function run(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function add(chosen: File[]) {
    if (!chosen.length) return;
    setUploading(true);
    await run(async () => {
      for (const file of chosen) await filesApi.upload(file);
    });
    setUploading(false);
    await load();
  }
  const ask = (prompt: string, attached: FileRecord[] = []) =>
    run(async () => {
      await startChatWith(prompt, attached);
      onChat();
    });
  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return (files || []).filter(
      (file) =>
        file.name.toLocaleLowerCase().includes(needle) &&
        (view === "all" ||
          (view === "spreadsheet" && file.kind === "spreadsheet") ||
          (view === "document" &&
            ["document", "pdf", "presentation", "text"].includes(file.kind)) ||
          (view === "picture" && file.kind === "image") ||
          (view === "audio" && file.kind === "audio")),
    );
  }, [files, query, view]);
  const shownPictures = ["all", "picture"].includes(view)
    ? pictures.filter((item) =>
        item.prompt
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()),
      )
    : [];
  const leftovers = (files || []).filter((file) => file.leftover);
  const empty = files && !files.length && !pictures.length;
  return (
    <main
      className="page files-page"
      data-dragging={dragging || undefined}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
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
        void add(Array.from(event.dataTransfer.files));
      }}
    >
      <PageHeader
        title={t("Files")}
        description={t("Everything Servus made for you, and what you added.")}
      >
        <button
          className="button secondary"
          disabled={uploading}
          onClick={() => input.current?.click()}
        >
          <Upload size={17} />
          {uploading ? t("Adding…") : t("Add files")}
        </button>
      </PageHeader>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept={FILE_TYPES}
        aria-label={t("Files to add")}
        onChange={(event) => {
          void add(Array.from(event.target.files || []));
          event.target.value = "";
        }}
      />
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      {empty ? (
        <EmptyState
          title={t("Ask for a file, get a file")}
          text={t(
            "Servus can write Excel tables, Word documents, PDFs and presentations. They appear here.",
          )}
        >
          <button
            className="button primary"
            onClick={() =>
              void ask(t("Make an Excel table for my monthly budget"))
            }
          >
            <FileSpreadsheet size={17} />
            {t("Make a budget table")}
          </button>
          <button
            className="button secondary"
            onClick={() => void ask(t("Write a Word document about "))}
          >
            <FileText size={17} />
            {t("Write a document")}
          </button>
          <button
            className="button secondary"
            onClick={() => void ask(t("Make a presentation about "))}
          >
            <Presentation size={17} />
            {t("Make a presentation")}
          </button>
        </EmptyState>
      ) : (
        files && (
          <>
            <Tabs
              label={t("Kinds of files")}
              idPrefix="files"
              value={view}
              onChange={setView}
              items={[
                { id: "all", label: t("All") },
                { id: "spreadsheet", label: t("Tables") },
                { id: "document", label: t("Documents") },
                { id: "picture", label: t("Pictures") },
                { id: "audio", label: t("Sounds") },
              ]}
            />
            <div
              role="tabpanel"
              id={`files-panel-${view}`}
              aria-labelledby={`files-tab-${view}`}
            >
              <SearchField
                className="files-search"
                label={t("Search files")}
                value={query}
                onChange={setQuery}
              />
              {view === "all" && !query && !!leftovers.length && (
                <p className="files-leftover">
                  {t("Files left from deleted chats: {count}", {
                    count: leftovers.length,
                  })}
                  <button
                    className="button secondary"
                    onClick={() => setClearing(true)}
                  >
                    <Trash2 size={16} />
                    {t("Delete them")}
                  </button>
                </p>
              )}
              {!!visible.length && (
                <ul className="file-list">
                  {visible.map((file) => (
                    <li key={file.id}>
                      <button
                        className="file-row"
                        onClick={() => setPreview(file)}
                        disabled={!file.available}
                      >
                        <FileIcon kind={file.kind} />
                        <span>
                          <strong>{file.name}</strong>
                          <small>
                            {file.available
                              ? `${fileKindLabel(file.kind)}, ${formatBytes(file.size_bytes)}`
                              : t("No longer in the folder")}
                          </small>
                        </span>
                        <time dateTime={file.updated_at}>
                          {new Date(file.updated_at).toLocaleDateString(
                            getLocale(),
                            { month: "short", day: "numeric" },
                          )}
                        </time>
                      </button>
                      <Menu
                        className="icon-button"
                        label={t("Options for {value0}", { value0: file.name })}
                        items={[
                          {
                            label: t("Open"),
                            icon: <SquareArrowOutUpRight />,
                            disabled: !file.available,
                            onSelect: () =>
                              void run(() => filesApi.open(file.id)),
                          },
                          {
                            label: t("Ask about it"),
                            icon: <MessageCircle />,
                            disabled: !file.available,
                            onSelect: () => void ask("", [file]),
                          },
                          {
                            label: t("Show in folder"),
                            icon: <FolderOpen />,
                            disabled: !file.available,
                            onSelect: () =>
                              void run(() => filesApi.reveal(file.id)),
                          },
                          {
                            label: t("Rename"),
                            icon: <Pencil />,
                            disabled: !file.available,
                            onSelect: () => setRenaming(file),
                          },
                          {
                            label: t("Delete"),
                            icon: <Trash2 />,
                            danger: true,
                            onSelect: () => setDeleting(file),
                          },
                        ]}
                      >
                        <Ellipsis size={18} />
                      </Menu>
                    </li>
                  ))}
                </ul>
              )}
              {!!shownPictures.length && (
                <section className="file-pictures">
                  {view === "all" && <h2>{t("Pictures you made")}</h2>}
                  <div>
                    {shownPictures.map((item) => (
                      <button
                        key={item.id}
                        onClick={() => setPicture(item)}
                        title={item.prompt}
                      >
                        <img
                          src={imageUrl(item.id)}
                          alt={item.prompt}
                          loading="lazy"
                        />
                      </button>
                    ))}
                  </div>
                </section>
              )}
              {!visible.length && !shownPictures.length && (
                <p className="files-none">{t("Nothing here yet.")}</p>
              )}
            </div>
          </>
        )
      )}
      {dragging && (
        <div className="drop-target" aria-hidden="true">
          <Upload size={34} />
          {t("Drop to add")}
        </div>
      )}
      {preview && (
        <FilePreview file={preview} onClose={() => setPreview(null)} />
      )}
      {picture && (
        <Modal
          wide
          title={t("Picture")}
          className="file-preview"
          onClose={() => setPicture(null)}
        >
          <div className="file-preview-body">
            <img src={imageUrl(picture.id)} alt={picture.prompt} />
          </div>
          <p className="file-picture-prompt">{picture.prompt}</p>
          <div className="file-preview-footer">
            <a
              className="button primary"
              href={`${imageUrl(picture.id)}?download=true`}
              download
            >
              <Download size={16} />
              {t("Save a copy")}
            </a>
          </div>
        </Modal>
      )}
      {renaming && (
        <RenameFile
          file={renaming}
          onClose={() => setRenaming(null)}
          onSaved={load}
        />
      )}
      {clearing && (
        <ConfirmDialog
          title={t("Delete the files left from deleted chats?")}
          action={t("Delete them")}
          onClose={() => setClearing(false)}
          onConfirm={async () => {
            try {
              for (const file of leftovers) await filesApi.remove(file.id);
            } finally {
              await load();
            }
          }}
        >
          <p>{t("These will be gone from this computer:")}</p>
          <ul className="files-leftover-names">
            {leftovers.map((file) => (
              <li key={file.id}>{file.name}</li>
            ))}
          </ul>
        </ConfirmDialog>
      )}
      {deleting && (
        <ConfirmDialog
          title={t("Delete this file?")}
          action={t("Delete file")}
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await filesApi.remove(deleting.id);
            await load();
          }}
        >
          <p>
            {t("“{name}” will be gone from this computer.", {
              name: deleting.name,
            })}
          </p>
        </ConfirmDialog>
      )}
    </main>
  );
}

function RenameFile({
  file,
  onClose,
  onSaved,
}: {
  file: FileRecord;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(file.name.replace(/\.[^.]+$/, ""));
  const [error, setError] = useState("");
  return (
    <Modal title={t("Rename file")} onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          try {
            await filesApi.rename(file.id, name.trim());
            await onSaved();
            onClose();
          } catch (e) {
            setError(errorMessage(e));
          }
        }}
      >
        <label>
          {t("File name")}
          <input
            autoFocus
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button className="button primary" disabled={!name.trim()}>
            {t("Rename")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
