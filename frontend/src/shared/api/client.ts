import { t } from "../i18n";
import { serverText } from "../i18n/messages";
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** The whole answer, for the few places that need its headers. */
export async function apiResponse(
  path: string,
  body?: unknown,
  method?: string,
  signal?: AbortSignal,
): Promise<Response> {
  const response = await fetch(`/api${path}`, {
    method: method || (body === undefined ? "GET" : "POST"),
    headers: { "Content-Type": "application/json", "X-Servus-Client": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    let message = t("The request could not be completed.");
    try {
      const error = await response.json();
      message = Array.isArray(error.detail)
        ? error.detail
            .map((item: { msg: string }) =>
              serverText(item.msg.replace("Value error, ", "")),
            )
            .join(" ")
        : error.detail || message;
    } catch {
      /* Keep a useful fallback for a stopped server. */
    }
    throw new ApiError(serverText(message), response.status);
  }
  return response;
}

export const errorMessage = (error: unknown) =>
  error instanceof Error
    ? serverText(error.message)
    : t("Something went wrong.");

export async function api<T>(
  path: string,
  body?: unknown,
  method?: string,
  signal?: AbortSignal,
): Promise<T> {
  return (await apiResponse(path, body, method, signal)).json();
}
export async function apiBlob(
  path: string,
  body?: unknown,
  method?: string,
  signal?: AbortSignal,
): Promise<Blob> {
  return (await apiResponse(path, body, method, signal)).blob();
}
