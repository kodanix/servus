import { Eye, FolderOpen } from "lucide-react";
import { useState } from "react";
import { errorMessage } from "../../shared/api/client";
import { t } from "../../shared/i18n";
import { formatBytes } from "../../shared/lib/format";
import { filesApi, type FileRecord } from "./api";
import { FileIcon, fileKindLabel } from "./FileIcon";
import { FilePreview } from "./FilePreview";
import "./files.css";

/** A file inside a chat: see it here, or open it in the program it belongs to. */
export function FileCard({ file }: { file: FileRecord }) {
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <div className="file-card">
      <button
        className="file-card-main"
        onClick={() => setPreview(true)}
        title={t("Look inside")}
      >
        <FileIcon kind={file.kind} size={26} />
        <span>
          <strong>{file.name}</strong>
          <small>
            {fileKindLabel(file.kind)}, {formatBytes(file.size_bytes)}
          </small>
        </span>
        <Eye size={17} aria-hidden="true" />
      </button>
      <div className="file-card-actions">
        <button
          className="button primary small"
          onClick={() => void run(() => filesApi.open(file.id))}
        >
          {t("Open")}
        </button>
        <button
          className="button secondary small"
          onClick={() => void run(() => filesApi.reveal(file.id))}
        >
          <FolderOpen size={15} />
          {t("Show in folder")}
        </button>
      </div>
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      {preview && <FilePreview file={file} onClose={() => setPreview(false)} />}
    </div>
  );
}
