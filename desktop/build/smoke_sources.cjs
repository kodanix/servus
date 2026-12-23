const {
  _electron: electron,
  expect,
} = require("../../frontend/node_modules/playwright/test");
const { mainWindow } = require("./main_window.cjs");
const path = require("node:path");
const fs = require("node:fs");
const root = path.resolve(process.argv[2]);
if (!root.split(path.sep).includes("artifacts"))
  throw new Error("Use an artifacts profile.");
fs.mkdirSync(root, { recursive: true });
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) =>
      !key.startsWith("PYTHON") &&
      !key.startsWith("UV_") &&
      key !== "ELECTRON_RUN_AS_NODE",
  ),
);
(async () => {
  const packaged = process.argv[3];
  const app = await electron.launch({
    executablePath: packaged ? path.resolve(packaged) : require("electron"),
    args: [
      ...(packaged ? [] : [path.resolve(__dirname, "..")]),
      "--data-dir=" + root,
    ],
    env,
    timeout: 60000,
    chromiumSandbox: true,
  });
  try {
    const page = await mainWindow(app);
    await page.waitForURL("servus://app/", { timeout: 90000 });
    const setup = await page.evaluate(async () =>
      (await fetch("/api/onboarding")).json(),
    );
    if (setup.needs_setup)
      await page
        .getByRole("button", { name: "Skip, I have my own model or key" })
        .click();
    const identity = await page.evaluate(async () => {
      const call = async (url, body) => {
        const response = await fetch("/api" + url, {
          method: body === undefined ? "GET" : "POST",
          headers: {
            "X-Servus-Client": "1",
            "Content-Type": "application/json",
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (!response.ok) throw new Error(await response.text());
        return response.json();
      };
      const project = await call("/projects", {
        name: "Native sources",
        template_id: "custom",
      });
      const response = await fetch(
        `/api/projects/${project.id}/documents?filename=source.csv`,
        {
          method: "POST",
          headers: { "X-Servus-Client": "1" },
          body: "item,amount\nA,12.50\nB,7.25",
        },
      );
      if (!response.ok) throw new Error(await response.text());
      const document = (await response.json()).document;
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        const records = await call(`/projects/${project.id}/documents`);
        if (records.find((row) => row.id === document.id)?.status === "ready")
          break;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      const task = await call("/tasks", {
        name: "Native source task",
        project_id: project.id,
        kind: "table_review",
        document_ids: [document.id],
      });
      await call(`/tasks/${task.id}/run`, {});
      localStorage.setItem("servus.page", "tasks");
      localStorage.setItem("servus.open.task", task.id);
      return { project: project.id, document: document.id, task: task.id };
    });
    const destination = path.join(root, "downloaded-source.csv");
    await app.evaluate(({ session }, destination) => {
      globalThis.sourceDownloadState = "waiting";
      session.defaultSession.on("will-download", (_event, item) => {
        item.setSavePath(destination);
        item.once("done", (_event, state) => {
          globalThis.sourceDownloadState = state;
        });
      });
    }, destination);
    await page.reload();
    await expect(page.locator(".task-result-content")).toContainText("19.75", {
      timeout: 30000,
    });
    await page.locator(".task-result-sources summary").click();
    await page.getByRole("link", { name: "Open source", exact: true }).click();
    await expect
      .poll(() => app.evaluate(() => globalThis.sourceDownloadState), {
        timeout: 15000,
      })
      .toBe("completed");
    if (fs.readFileSync(destination, "utf8") !== "item,amount\nA,12.50\nB,7.25")
      throw new Error("Source content changed");
    await page.screenshot({ path: path.join(root, "native-source.png") });
    console.log(
      JSON.stringify({
        native_source_download: true,
        identity,
        original_bytes_preserved: true,
      }),
    );
  } finally {
    await app.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
