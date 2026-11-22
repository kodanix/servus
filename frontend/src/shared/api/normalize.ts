export const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
export const text = (value: unknown, fallback = "") =>
  typeof value === "string" ? value : fallback;
export const optionalText = (value: unknown) =>
  typeof value === "string" ? value : undefined;
export const optionalNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;
