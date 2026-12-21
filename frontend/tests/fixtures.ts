import { test as base } from "@playwright/test";
import path from "node:path";

export { expect } from "@playwright/test";
export type { Page, Locator } from "@playwright/test";

/** The project's Python, on Windows or Linux. */
export const venvPython = path.resolve(
  process.platform === "win32"
    ? "../.venv/Scripts/python.exe"
    : "../.venv/bin/python",
);

// Metadata-only browser fixtures must never trigger an explicit model preload.
// Normal browsing no longer calls this endpoint; residency tests watch for regressions.
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route("**/api/text/chats/*/activate", (route) =>
      route.fulfill({ status: 202, json: {} }),
    );
    await use(page);
  },
});
