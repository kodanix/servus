/** Reads tolerate unavailable storage and malformed values from older app versions. */
export function readPreference(key: string, fallback = "") {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

export function readJsonPreference<T>(
  key: string,
  fallback: T,
  accepts: (value: unknown) => value is T,
): T {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return accepts(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

/** Writes intentionally surface quota failures so the feature can warn about unsaved drafts. */
export function writeJsonPreference(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
}
