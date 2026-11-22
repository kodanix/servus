import { serverText } from "../../shared/i18n/messages";
import { useState } from "react";
import { Download, MessageSquare, RefreshCw } from "lucide-react";
import { apiBlob, errorMessage } from "../../shared/api/client";
import { t } from "../../shared/i18n";
import { downloadBlob } from "../../shared/lib/download";
import { formatBytes } from "../../shared/lib/format";
import { CopyButton } from "../../shared/ui/CopyButton";
import { Modal } from "../../shared/ui/Modal";
import { Select } from "../../shared/ui/Select";
import type { DocumentAsk, DocumentPreview as Preview } from "./types";

export function DocumentPreview({
  document,
  onClose,
  onAsk,
  onReindex,
}: {
  document: Preview;
  onClose: () => void;
  onAsk?: DocumentAsk;
  onReindex: () => void;
}) {
  const [format, setFormat] = useState("txt");
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [shown, setShown] = useState(20);
  async function download() {
    setExporting(true);
    setError("");
    try {
      downloadBlob(
        await apiBlob(`/documents/${document.id}/export?format=${format}`),
        `${document.name}.${format}`,
      );
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setExporting(false);
    }
  }
  return (
    <Modal title={document.name} onClose={onClose} wide>
      <div className="document-preview">
        <p className="field-hint">
          {t(
            "Extracted text is a reading aid. Check the original for layout, signatures and OCR errors.",
          )}
        </p>
        <div className="document-actions">
          <a
            className="button secondary"
            href={document.source_url}
            download={document.name}
          >
            <Download size={15} />
            {t("Original file")}
          </a>
          {onAsk && (
            <button
              className="button primary"
              onClick={() => onAsk([document.id])}
            >
              <MessageSquare size={15} />
              {t("Ask about this file")}
            </button>
          )}
          <button className="button secondary" onClick={onReindex}>
            <RefreshCw size={15} />
            {t("Reindex")}
          </button>
        </div>
        {document.warnings.length > 0 && (
          <details className="document-details">
            <summary>{t("Reading notes")}</summary>
            <ul>
              {document.warnings.map((note) => (
                <li key={note}>{serverText(note)}</li>
              ))}
            </ul>
          </details>
        )}
        <details className="document-details">
          <summary>{t("File details and export")}</summary>
          <dl>
            <dt>{t("Size")}</dt>
            <dd>{formatBytes(document.size_bytes)}</dd>
            <dt>{t("Path")}</dt>
            <dd>
              <code>{document.path}</code>
              <CopyButton value={document.path} label={t("Copy path")} />
            </dd>
            <dt>SHA-256</dt>
            <dd>
              <code>{document.sha256}</code>
            </dd>
          </dl>
          <div className="document-actions">
            <Select
              aria-label={t("Export format")}
              value={format}
              onValueChange={setFormat}
            >
              {["txt", "md", "csv", "docx", "pdf"].map((value) => (
                <option key={value} value={value}>
                  {value.toUpperCase()}
                </option>
              ))}
            </Select>
            <button
              className="button secondary"
              onClick={() => void download()}
              disabled={exporting}
            >
              <Download size={15} />
              {t("Export cited excerpts")}
            </button>
          </div>
          <p className="field-hint">
            {t(
              "CSV exports citation, source, location and text columns. DOCX and text formats support all languages; PDF font coverage is limited.",
            )}
          </p>
        </details>
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
        {document.tables.map((table) => (
          <details className="document-details" key={table.name} open>
            <summary>
              {table.name} · {t("{count} rows", { count: table.row_count })}
            </summary>
            <div
              className="document-table-scroll"
              tabIndex={0}
              role="region"
              aria-label={table.name}
            >
              <table>
                <tbody>
                  {table.rows.map((row, index) => (
                    <tr key={index}>
                      {row.map((cell, column) =>
                        index === 0 ? (
                          <th scope="col" key={column}>
                            {cell}
                          </th>
                        ) : (
                          <td key={column}>{cell}</td>
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {table.preview_truncated && (
              <p className="field-hint">
                {t(
                  "Preview shows the first 200 rows. Search includes the full imported table.",
                )}
              </p>
            )}
          </details>
        ))}
        <div className="document-excerpts">
          {document.chunks.slice(0, shown).map((chunk) => (
            <article
              key={chunk.citation}
              className="document-excerpt"
              id={chunk.citation}
            >
              <header>
                <strong>{chunk.locator}</strong>
                <CopyButton
                  value={`${chunk.citation} ${document.name} · ${chunk.locator}\n${chunk.text}`}
                  label={t("Copy with citation")}
                />
              </header>
              <pre>{chunk.text}</pre>
              <small>{chunk.citation}</small>
            </article>
          ))}
        </div>
        {document.chunks.length > shown && (
          <button
            className="button secondary"
            onClick={() => setShown((value) => value + 20)}
          >
            {t("Show more")}
          </button>
        )}
      </div>
    </Modal>
  );
}
