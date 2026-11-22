import { ApiError } from "../../shared/api/client";
import { t } from "../../shared/i18n";

export const DOCUMENT_ACCEPT =
  ".pdf,.docx,.xlsx,.csv,.tsv,.txt,.md,.log,.json,.png,.jpg,.jpeg,.webp";
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

export async function uploadDocument(
  projectId: string,
  file: File,
  signal?: AbortSignal,
) {
  if (!file.size || file.size > MAX_DOCUMENT_BYTES)
    throw new Error(t("Choose a nonempty document smaller than 20 MiB."));
  const response = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/documents?filename=${encodeURIComponent(file.name)}`,
    {
      method: "POST",
      headers: {
        "X-Servus-Client": "1",
        "Content-Type": "application/octet-stream",
      },
      body: file,
      signal,
    },
  );
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new ApiError(
      typeof error.detail === "string"
        ? t(error.detail)
        : t("The document could not be imported."),
      response.status,
    );
  }
  return response.json();
}
