import {
  Captions,
  Download,
  FolderOpen,
  LoaderCircle,
  SquareArrowOutUpRight,
} from "lucide-react";
import { useEffect, useState } from "react";
import { errorMessage } from "../../shared/api/client";
import { useJobs } from "../../shared/api/resources";
import { number, t } from "../../shared/i18n";
import { serverText } from "../../shared/i18n/messages";
import { Modal } from "../../shared/ui/Modal";
import { MessageMarkdown } from "../chat/components/MessageMarkdown";
import { filesApi, type FileContents, type FileRecord } from "./api";

const column = (index: number): string =>
  (index >= 26 ? column(Math.floor(index / 26) - 1) : "") +
  String.fromCharCode(65 + (index % 26));
const numeric = (cell: string) =>
  /^-?[\d\s.,%]+$/.test(cell) && /\d/.test(cell);

/** A sound with its player, and what is said in it once somebody asked for that. */
function Recording({
  file,
  text,
  onText,
}: {
  file: FileRecord;
  text: string;
  onText: (text: string) => void;
}) {
  const { data: jobs } = useJobs();
  const [started, setStarted] = useState("");
  const [error, setError] = useState("");
  const job = jobs.find((item) => item.id === started);
  const working =
    !!started && (!job || ["queued", "running"].includes(job.status));
  const heard = (job as { result?: { text?: string } } | undefined)?.result
    ?.text;
  useEffect(() => {
    if (job?.status === "completed" && heard) onText(heard);
  }, [job?.status, heard]);
  return (
    <div className="file-recording">
      <audio controls src={filesApi.contentUrl(file.id)} aria-label={file.name}>
        <track kind="captions" />
      </audio>
      {text ? (
        <p dir="auto">{text}</p>
      ) : job?.status === "completed" ? (
        <p className="muted">{t("No words were heard in this recording.")}</p>
      ) : (
        <button
          className="button secondary"
          disabled={working}
          onClick={() => {
            setError("");
            filesApi
              .transcribe(file.id)
              .then((next) => setStarted(next.id))
              .catch((cause) => setError(errorMessage(cause)));
          }}
        >
          {working ? (
            <LoaderCircle size={16} className="spin" />
          ) : (
            <Captions size={17} />
          )}
          {working
            ? job?.message
              ? serverText(job.message)
              : t("Listening…")
            : t("Write down what is said")}
        </button>
      )}
      {(error || job?.status === "failed") && (
        <p className="error-inline" role="alert">
          {error || serverText(job!.message)}
        </p>
      )}
    </div>
  );
}

/** Shows what is in a file without leaving Servus. */
export function FilePreview({
  file,
  onClose,
}: {
  file: FileRecord;
  onClose: () => void;
}) {
  const [contents, setContents] = useState<FileContents | null>(null);
  const [sheet, setSheet] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    void filesApi
      .preview(file.id)
      .then((value) => live && setContents(value))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [file.id]);
  async function run(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  const table = contents?.tables[sheet];
  const columns = Math.max(0, ...(table?.rows.map((row) => row.length) || []));
  return (
    <Modal title={file.name} onClose={onClose} wide className="file-preview">
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      <div className="file-preview-body" tabIndex={0}>
        {!contents ? (
          !error && (
            <div className="file-preview-loading" role="status">
              <LoaderCircle className="spin" size={22} />
              {t("Opening…")}
            </div>
          )
        ) : contents.kind === "audio" ? (
          <Recording
            file={file}
            text={contents.text}
            onText={(text) => setContents({ ...contents, text })}
          />
        ) : contents.kind === "image" ? (
          <img src={filesApi.contentUrl(file.id)} alt={file.name} />
        ) : table ? (
          <table>
            <thead>
              <tr>
                <th aria-label={t("Row")} />
                {Array.from({ length: columns }, (_, index) => (
                  <th key={index}>{column(index)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, index) => (
                <tr key={index}>
                  <th scope="row">{index + 1}</th>
                  {Array.from({ length: columns }, (_, cell) => (
                    <td
                      key={cell}
                      data-number={numeric(row[cell] || "") || undefined}
                    >
                      {row[cell]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : contents.text ? (
          /\.(md|docx|pptx)$/i.test(file.name) ? (
            <div className="chat-message-content">
              <MessageMarkdown content={contents.text} />
            </div>
          ) : (
            <pre>{contents.text}</pre>
          )
        ) : (
          <p className="muted">{t("There is no text to show in this file.")}</p>
        )}
      </div>
      {table && table.row_count > table.rows.length && (
        <p className="field-hint">
          {t("Showing the first {shown} of {total} rows.", {
            shown: number(table.rows.length),
            total: number(table.row_count),
          })}
        </p>
      )}
      <div className="file-preview-footer">
        {contents && contents.tables.length > 1 && (
          <div className="file-sheets">
            {contents.tables.map((item, index) => (
              <button
                key={item.name}
                aria-pressed={index === sheet}
                onClick={() => setSheet(index)}
              >
                {item.name}
              </button>
            ))}
          </div>
        )}
        <a
          className="button secondary"
          href={filesApi.contentUrl(file.id, true)}
          download={file.name}
        >
          <Download size={16} />
          {t("Save a copy")}
        </a>
        <button
          className="button secondary"
          onClick={() => void run(() => filesApi.reveal(file.id))}
        >
          <FolderOpen size={16} />
          {t("Show in folder")}
        </button>
        <button
          className="button primary"
          onClick={() => void run(() => filesApi.open(file.id))}
        >
          <SquareArrowOutUpRight size={16} />
          {t("Open")}
        </button>
      </div>
    </Modal>
  );
}
