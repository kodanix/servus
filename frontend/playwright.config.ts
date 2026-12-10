import { defineConfig } from "@playwright/test";
import path from "node:path";

const runFolder = path.resolve(`../artifacts/e2e-${Date.now()}`);
const python = path.resolve(
  process.platform === "win32"
    ? "../.venv/Scripts/python.exe"
    : "../.venv/bin/python",
);

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  fullyParallel: false,
  use: {
    baseURL: "http://127.0.0.1:7866",
    headless: true,
    viewport: { width: 1440, height: 1000 },
    // Most suites exercise every page; simple-mode.spec.ts covers the default menu.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: "http://127.0.0.1:7866",
          localStorage: [{ name: "servus.advanced", value: "1" }],
        },
      ],
    },
  },
  outputDir: "../artifacts/playwright",
  reporter: "list",
  webServer: {
    command: `"${python}" -m servus --port 7866`,
    url: "http://127.0.0.1:7866/api/system",
    reuseExistingServer: false,
    timeout: 30000,
    env: {
      SERVUS_DATA_DIR: path.join(runFolder, "data"),
      SERVUS_PROJECTS_DIR: path.join(runFolder, "projects"),
    },
  },
});
