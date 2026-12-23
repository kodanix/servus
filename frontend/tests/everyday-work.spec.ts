import { test, expect } from "./fixtures";
import { chooseOption } from "./select-helper";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import path from "node:path";

const headers = { "X-Servus-Client": "1" };
test("a saved workflow task opens its exact completed workflow result", async ({
  page,
}) => {
  const project = await (
    await page.request.post("/api/projects", {
      headers,
      data: { name: "Task workflow", template_id: "custom" },
    })
  ).json();
  const workflowResponse = await page.request.post("/api/automations", {
    headers,
    data: {
      name: "Saved workflow output",
      schema_version: 1,
      nodes: [
        {
          id: "input",
          kind: "prompts",
          position: { x: 0, y: 0 },
          config: { prompts: ["A reusable workflow result."] },
        },
        {
          id: "save",
          kind: "save_text",
          position: { x: 300, y: 0 },
          config: { project_id: project.id, filename: "saved-task" },
        },
      ],
      edges: [{ id: "a", source: "input", target: "save" }],
    },
  });
  expect(workflowResponse.ok()).toBeTruthy();
  const workflow = await workflowResponse.json();
  const taskResponse = await page.request.post("/api/tasks", {
    headers,
    data: {
      name: "Repeat my workflow",
      project_id: project.id,
      kind: "workflow",
      workflow_id: workflow.id,
    },
  });
  expect(taskResponse.ok()).toBeTruthy();
  const task = await taskResponse.json();
  const runResponse = await page.request.post(`/api/tasks/${task.id}/run`, {
    headers,
    data: {},
  });
  expect(runResponse.ok()).toBeTruthy();
  await page.addInitScript((id) => {
    localStorage.setItem("servus.page", "tasks");
    localStorage.setItem("servus.open.task", id);
  }, task.id);
  await page.goto("/");
  await expect(page.locator(".task-result-content")).toContainText(
    "A reusable workflow result.",
    { timeout: 20000 },
  );
  await page.getByRole("button", { name: "Open automation results" }).click();
  const result = page
    .locator(".run-text-results")
    .filter({ hasText: "saved-task" });
  await expect(result).toBeVisible();
  await result.locator("summary").first().click();
  await expect(result.locator("pre").first()).toContainText(
    "A reusable workflow result.",
  );
});

for (const theme of ["dark", "light"]) {
  test(`${theme} everyday task completes, exports, and stays usable at small widths`, async ({
    page,
  }) => {
    const project = await (
      await page.request.post("/api/projects", {
        headers,
        data: { name: `Everyday ${theme}`, template_id: "custom" },
      })
    ).json();
    await page.addInitScript(
      ({ theme, id }) => {
        localStorage.setItem("servus.theme", theme);
        localStorage.setItem("servus.page", "tasks");
        localStorage.setItem("servus.project", id);
      },
      { theme, id: project.id },
    );
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Tasks", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: /^Review a table/ }).click();
    await page.locator("summary").filter({ hasText: "More options" }).click();
    await page
      .getByLabel("Name", { exact: true })
      .fill(`Weekly totals ${theme}`);
    await chooseOption(page.getByLabel("Save results in"), project.id);
    await page
      .getByLabel("Paste CSV data")
      .fill("name,amount\nAlice,12.50\nBob,7.25\nCarol,\n");
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await expect(page.locator(".task-result").first()).toContainText("19.75", {
      timeout: 20000,
    });
    await expect(page.locator(".task-result").first()).toContainText(/Done/);
    const download = page.waitForEvent("download");
    await page
      .locator(".task-result")
      .first()
      .getByRole("button", { name: "Save as file", exact: true })
      .click();
    expect((await download).suggestedFilename()).toContain(".md");
    await page.screenshot({
      path: `../artifacts/everyday-task-${theme}.png`,
      fullPage: true,
    });
    for (const width of [390, 320, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      const layout = await page.evaluate(() => ({
        width: innerWidth,
        actual: document.documentElement.scrollWidth,
        outside: [...document.querySelectorAll(".tasks-page *")]
          .filter(
            (element) => element.getBoundingClientRect().right > innerWidth + 1,
          )
          .slice(0, 12)
          .map((element) => ({
            tag: element.tagName,
            class: element.className,
            width: element.getBoundingClientRect().width,
          })),
      }));
      expect(layout.actual, JSON.stringify(layout)).toBeLessThanOrEqual(
        layout.width,
      );
      expect(
        (
          await new AxeBuilder({ page })
            .include(".tasks-page")
            .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
            .analyze()
        ).violations,
      ).toEqual([]);
    }
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Search workspace" });
    await dialog.getByRole("combobox").fill(`Weekly totals ${theme}`);
    await expect(
      dialog.getByRole("option", {
        name: new RegExp(`Weekly totals ${theme}`),
      }),
    ).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("heading", { name: `Weekly totals ${theme}`, level: 1 }),
    ).toBeVisible();
  });
}

test("document upload creates an explicitly scoped chat draft and command search finds the file", async ({
  page,
}) => {
  const project = await (
    await page.request.post("/api/projects", {
      headers,
      data: { name: "Document work", template_id: "custom" },
    })
  ).json();
  await page.addInitScript((id) => {
    localStorage.setItem("servus.page", "studio");
    localStorage.setItem("servus.project", id);
    localStorage.setItem(`servus.project.section.${id}`, "documents");
  }, project.id);
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: "Quote-everyday.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Supplier: Acme\nPrice: EUR 400\nDelivery: 12 days"),
    });
  await expect(
    page.getByRole("checkbox", { name: "Select Quote-everyday.txt" }),
  ).toBeEnabled({
    timeout: 30000,
  });
  await page.getByRole("checkbox").last().check();
  await page.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(page.locator(".chat-document-draft")).toContainText("1");
  await expect(page.locator("textarea[data-chat-composer]")).not.toBeEmpty();
  await page.keyboard.press("Control+k");
  await page
    .getByRole("dialog", { name: "Search workspace" })
    .getByRole("combobox")
    .fill("Quote-everyday");
  await expect(
    page.getByRole("option", { name: /Quote-everyday/ }),
  ).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator(".documents-panel")).toContainText(
    "Quote-everyday.txt",
  );
});

test("code project previews, applies and undoes an edit without changing the source", async ({
  page,
}) => {
  const system = await (await page.request.get("/api/system")).json();
  const source = path.join(system.data_dir, "everyday-code-fixture");
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(path.join(source, "main.py"), 'print("before")\n');
  const project = await (
    await page.request.post("/api/projects", {
      headers,
      data: { name: "Code work", template_id: "custom" },
    })
  ).json();
  await page.addInitScript((id) => {
    localStorage.setItem("servus.page", "studio");
    localStorage.setItem("servus.project", id);
    localStorage.setItem(`servus.project.section.${id}`, "code");
  }, project.id);
  await page.goto("/");
  await page.getByLabel("Source folder", { exact: true }).fill(source);
  await page.getByRole("button", { name: "Import project copy" }).click();
  await page.getByRole("button", { name: "main.py", exact: true }).click();
  await page.getByLabel("Source editor").fill('print("after")\n');
  await page.getByRole("button", { name: "Preview edit" }).click();
  await expect(page.locator(".repository-patches")).toContainText(
    '+print("after")',
  );
  await page.getByRole("button", { name: "Apply to project copy" }).click();
  await expect(page.getByLabel("Source editor")).toHaveValue(
    'print("after")\n',
  );
  expect(fs.readFileSync(path.join(source, "main.py"), "utf8")).toBe(
    'print("before")\n',
  );
  await expect(page.locator(".repository-patches summary")).toContainText(
    "applied",
  );
  await page.getByRole("button", { name: "Undo edit" }).click();
  await expect(page.getByLabel("Source editor")).toHaveValue(
    'print("before")\n',
  );
  await page.getByText("Original folder access", { exact: false }).click();
  await page
    .getByRole("button", { name: "Disconnect source", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Git status", exact: true }),
  ).toBeDisabled();
  await expect(page.getByLabel("Source editor")).toHaveValue(
    'print("before")\n',
  );
  await page
    .getByRole("button", { name: "Reconnect source", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Git status", exact: true }),
  ).toBeEnabled();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByRole("tab", { name: "Connections", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Bring your own inputs" }),
  ).toBeVisible();
  expect(
    (
      await new AxeBuilder({ page })
        .include(".repository-panel")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
});
