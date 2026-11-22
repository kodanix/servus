import { ExternalLink } from "lucide-react";
import { ChatImages } from "./ChatImages";
import type { ChatAttachment } from "../types";
import { DownloadLink, type ProjectFile } from "../../web/ProjectDownloads";

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
export function WebResult({ value }: { value: unknown }) {
  const result = record(value);
  const sources = Array.isArray(result.sources)
    ? result.sources.map(record)
    : [];
  const file = record(record(result.job).result);
  const asset = record(result.image);
  return (
    <div className="web-result">
      {!!sources.length && (
        <ul className="web-sources">
          {sources
            .filter(
              (s) => typeof s.url === "string" && /^https?:\/\//i.test(s.url),
            )
            .map((source, i) => (
              <li key={i}>
                <a href={String(source.url)} target="_blank" rel="noreferrer">
                  <ExternalLink size={13} />
                  {String(source.title || source.url)}
                </a>
              </li>
            ))}
        </ul>
      )}
      {file.download_url !== undefined && (
        <DownloadLink file={file as ProjectFile} />
      )}
      {asset.interpretation === "ocr" && typeof asset.url === "string" && (
        <ChatImages attachments={[asset as ChatAttachment]} />
      )}
    </div>
  );
}
