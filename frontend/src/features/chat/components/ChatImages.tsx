import { t } from "../../../shared/i18n";
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { ChatAttachment } from "../types";

export function ImageDraft({
  file,
  disabled,
  onRemove,
}: {
  file: File;
  disabled: boolean;
  onRemove: () => void;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return (
    <div className="chat-image-draft">
      {url && <img src={url} alt={file.name} />}
      <span title={file.name}>{file.name}</span>
      <button
        className="icon-button"
        type="button"
        disabled={disabled}
        aria-label={t("Remove {value0}", { value0: file.name })}
        onClick={onRemove}
      >
        <X size={14} />
      </button>
    </div>
  );
}

export function ChatImages({ attachments }: { attachments: ChatAttachment[] }) {
  return (
    <div className="chat-images">
      {attachments
        .filter((item) =>
          /^\/api\/text\/attachments\/[a-f0-9]+\/content$/.test(item.url),
        )
        .map((item) => (
          <details key={item.id} className="chat-image-result">
            <summary>
              <img src={item.url} alt={item.name} loading="lazy" />
              <span>
                {item.name}
                <small>{t("Extracted text · OCR")}</small>
              </span>
            </summary>
            <a href={item.url} target="_blank" rel="noreferrer">
              {t("Open image")}
            </a>
            <p>
              {item.text ||
                t(
                  "No readable text found. This model cannot interpret the visual content.",
                )}
            </p>
          </details>
        ))}
    </div>
  );
}
