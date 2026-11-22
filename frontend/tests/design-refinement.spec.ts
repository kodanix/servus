import { chatResponse } from "./chat-helpers";
import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "./fixtures";
import { chooseOption } from "./select-helper";

const headers = { "X-Servus-Client": "1" };
async function start(page: Page, section = "projects") {
  await page.addInitScript((section) => {
    localStorage.setItem("servus.page", section);
    localStorage.setItem("servus.insights.tab", "overview");
  }, section);
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "App settings", exact: true }),
  ).toBeVisible();
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
}

test("appearance persists, syncs between windows, follows the system only when selected, and is keyboard accessible", async ({
  page,
  context,
}) => {
  await start(page);
  await page.getByRole("button", { name: "App settings", exact: true }).click();
  const appearance = page.getByRole("combobox", {
    name: "Appearance",
    exact: true,
  });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(appearance).toBeVisible();
  await appearance.focus();
  await expect(appearance).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("option", { name: "Dark theme", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(
    page.getByRole("option", { name: "Light theme", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "App settings", exact: true }).click();
  const other = await context.newPage();
  await other.goto("/");
  await chooseOption(appearance, "dark");
  await expect(other.locator("html")).toHaveAttribute("data-theme", "dark");
  await chooseOption(appearance, "system");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await chooseOption(appearance, "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await other.close();
});

test("projects scale with the window, appearance remains reachable, and project breadcrumbs are removed", async ({
  page,
}) => {
  for (let i = 0; i < 10; i++)
    await page.request.post("/api/projects", {
      headers,
      data: { name: `Responsive project ${i + 1}` },
    });
  await start(page);
  await expect(page.locator(".project-card").first()).toBeVisible();
  const counts: number[] = [];
  for (const width of [2200, 1440, 900, 590, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await noOverflow(page);
    counts.push(
      await page
        .locator(".project-grid")
        .evaluate(
          (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length,
        ),
    );
    await expect(
      page.getByRole("button", { name: "App settings", exact: true }),
    ).toBeVisible();
  }
  expect(counts[0]).toBeGreaterThan(counts[1]);
  expect(counts[1]).toBeGreaterThan(counts[2]);
  expect(counts[3]).toBe(2);
  expect(counts[5]).toBe(1);
  await page
    .getByRole("button", { name: "Open Responsive project 1", exact: true })
    .click();
  await expect(page.locator(".breadcrumbs, .topbar")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Responsive project 1", exact: true }),
  ).toBeVisible();
  await noOverflow(page);
});

for (const theme of ["dark", "light"]) {
  test(`${theme} theme has readable contrast and labeled controls across all main pages`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await start(page);
    await page
      .getByRole("button", { name: "App settings", exact: true })
      .click();
    await chooseOption(
      page.getByRole("combobox", { name: "Appearance", exact: true }),
      theme,
    );
    await page
      .getByRole("button", { name: "Close dialog", exact: true })
      .click();
    const failures: unknown[] = [];
    for (const name of [
      "Chat",
      "Projects",
      "Train",
      "Automation",
      "Models",
      "Insights",
      "Extensions",
    ]) {
      await page
        .locator(".sidebar")
        .getByRole("button", { name, exact: true })
        .click();
      await expect(page.locator("main")).toBeVisible();
      if (name === "Chat")
        await expect(page.getByLabel("Message", { exact: true })).toBeVisible();
      else
        await expect(
          page
            .getByRole("heading", {
              name:
                (
                  {
                    Projects: "Your projects",
                    Train: "Train your models",
                    Models: "Your models",
                    Automation: "Automation BETA",
                  } as Record<string, string>
                )[name] || name,
              exact: true,
            })
            .first(),
        ).toBeVisible();
      const result = await new AxeBuilder({ page })
        .withRules([
          "color-contrast",
          "button-name",
          "label",
          "aria-valid-attr-value",
        ])
        .analyze();
      failures.push(
        ...result.violations.map((v) => ({
          page: name,
          id: v.id,
          nodes: v.nodes.map((n) => ({
            target: n.target,
            summary: n.failureSummary,
          })),
        })),
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await noOverflow(page);
      await expect(
        page.getByRole("button", { name: "App settings", exact: true }),
      ).toBeVisible();
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
    expect(failures).toEqual([]);
  });
}

async function codeReply(page: Page) {
  const content =
    "A short example:\n\n```python\nprint('hello <world>')\nprint('λ')\n```\n\nUse `inline()` with:\n\n- One step\n- Another step\n\n```\nexact unlabelled text\n```";
  const chat = {
    id: "copy-fixture",
    title: "Code examples",
    model_id: "copy-model",
    context_window: 4096,
    max_tokens: 128,
    temperature: 0.7,
    system_prompt: "",
    messages: [
      {
        id: "reply",
        role: "assistant",
        content,
        status: "completed",
        model_name: "Example model",
      },
    ],
    context_chat_ids: [],
    archived: false,
    updated_at: new Date().toISOString(),
    folder: "fixture",
    message_count: 1,
    preview: "Example",
    active: false,
  };
  await page.route("**/api/text/models", (route) =>
    route.fulfill({
      json: [
        {
          id: "copy-model",
          name: "Example model",
          family: "qwen2",
          size_bytes: 1,
          source: "local",
        },
      ],
    }),
  );
  await page.route("**/api/providers/models", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/text/chats", (route) =>
    route.fulfill({ json: [chat] }),
  );
  await page.route("**/api/text/chats/page?*", (route) =>
    route.fulfill({ json: { items: [chat], total: 1, next_cursor: null } }),
  );
  await page.route("**/api/text/chats/copy-fixture{,/updates*}", (route) =>
    route.fulfill({ json: chatResponse(route.request().url(), chat) }),
  );
  await page.addInitScript(() =>
    localStorage.setItem("servus.chat", "copy-fixture"),
  );
  await start(page, "text");
  return content;
}

test("code and full reply copy exactly, snippets download, and clipboard failure is visible", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const content = await codeReply(page);
  const blocks = page.locator(".message-code-block");
  await expect(blocks).toHaveCount(2);
  await expect(blocks.first().locator(".code-toolbar > span")).toHaveText(
    "python",
  );
  await blocks
    .first()
    .getByRole("button", { name: "Copy code", exact: true })
    .click();
  expect(
    (await page.evaluate(() => navigator.clipboard.readText())).replaceAll(
      "\r\n",
      "\n",
    ),
  ).toBe("print('hello <world>')\nprint('λ')\n");
  await blocks
    .last()
    .getByRole("button", { name: "Copy code", exact: true })
    .click();
  expect(
    (await page.evaluate(() => navigator.clipboard.readText())).replaceAll(
      "\r\n",
      "\n",
    ),
  ).toBe("exact unlabelled text\n");
  await page.getByRole("button", { name: "Copy message", exact: true }).click();
  expect(
    (await page.evaluate(() => navigator.clipboard.readText())).replaceAll(
      "\r\n",
      "\n",
    ),
  ).toBe(content);
  const download = page.waitForEvent("download");
  await blocks
    .first()
    .getByRole("button", { name: "Download code", exact: true })
    .click();
  const saved = await download;
  expect(saved.suggestedFilename()).toBe("snippet.py");
  expect(await readFile((await saved.path())!, "utf8")).toBe(
    await blocks.first().locator("pre").textContent(),
  );
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw new Error("Blocked");
    };
  });
  await blocks
    .first()
    .getByRole("button", { name: "Copy code", exact: true })
    .click();
  await expect(blocks.first().getByRole("status")).toContainText(
    "Could not copy",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
});

test("statistics have distinct icons, keyboard chart exploration, data tables, and reduced motion", async ({
  page,
}) => {
  await page.route("**/api/insights/usage", (route) =>
    route.fulfill({
      json: {
        images: 19,
        replies: 16,
        chats: 5,
        output_tokens: 95,
        input_tokens: 100,
        measured_replies: 16,
        training_runs: 0,
        workflow_runs: 1,
        daily: [
          { date: "2026-11-17", images: 2, replies: 1 },
          { date: "2026-11-18", images: 4, replies: 2 },
        ],
        models: [],
        dimensions: [],
        jobs: { completed: 8, failed: 1, cancelled: 1 },
      },
    }),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await start(page, "insights");
  await expect(page.locator(".stat-card .feature-icon")).toHaveCount(4);
  const slider = page.getByRole("slider", { name: "Explore creations" });
  await slider.focus();
  await slider.press("Home");
  await expect(slider).toHaveAttribute(
    "aria-valuetext",
    "2026-11-17: 3 creations",
  );
  await page.getByRole("button", { name: "Column chart", exact: true }).click();
  await expect(page.locator(".chart-columns rect")).toHaveCount(2);
  await expect(slider).toHaveAttribute(
    "aria-valuetext",
    "2026-11-17: 3 creations",
  );
  await expect(
    page.getByRole("img", {
      name: "Job outcomes: cancelled 1, completed 8, failed 1",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".outcome-legend")).toContainText("80%");
  await page.getByText("View data", { exact: true }).first().click();
  await expect(
    page.getByRole("table", { name: "creations data" }),
  ).toContainText("2026-11-17");
  expect(
    await page
      .locator(".stat-value")
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(
    await page
      .locator(".stat-value")
      .first()
      .evaluate((el) => getComputedStyle(el).animationDuration),
  ).toBe("0.44s");
  await page.getByRole("button", { name: "Line chart", exact: true }).click();
  expect(
    await page
      .locator(".chart-line")
      .first()
      .evaluate((el) => getComputedStyle(el).animationDuration),
  ).toBe("0.6s");
  await page.getByRole("button", { name: /^View storage:/ }).click();
  await expect(
    page.getByRole("tab", { name: "Storage", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
});

test("model preparation stays compact, task details are optional, and cancellation and failures remain accessible", async ({
  page,
}) => {
  let phase = "loading";
  let cancelled = false;
  await page.route("**/api/runtime", (route) =>
    route.fulfill({
      json: {
        alive: false,
        busy: phase === "loading",
        server_pid: 1,
        chat_focus: {
          chat_id: "copy-fixture",
          chat_title: "Assistant validation",
          model_id: "copy-model",
          phase,
        },
      },
    }),
  );
  await page.route("**/api/jobs", (route) =>
    route.fulfill({
      json: cancelled
        ? []
        : [
            {
              id: "preparation",
              kind: "chat-model-load",
              title: "Preparing model for Assistant validation",
              status: "running",
              progress: 30,
              message: "Loading weights",
              created_at: new Date().toISOString(),
            },
          ],
    }),
  );
  await page.route("**/api/jobs/preparation/cancel", (route) => {
    cancelled = true;
    phase = "ready";
    return route.fulfill({ json: { status: "cancelled" } });
  });
  await codeReply(page);
  await expect(
    page.getByRole("status", { name: "Loading selected model" }),
  ).toBeVisible();
  await expect(
    page.getByText("Preparing model for Assistant validation", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".job-toast")).toHaveCount(0);
  await page
    .getByLabel("Message", { exact: true })
    .fill("I can write while loading");
  await page.setViewportSize({ width: 320, height: 844 });
  await noOverflow(page);
  await page
    .getByRole("button", { name: "Tasks in progress", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Current tasks" }),
  ).toContainText("Loading weights");
  await page
    .getByRole("button", {
      name: "Cancel Preparing model for Assistant validation",
      exact: true,
    })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "All tasks have finished",
  );
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(
    page.getByRole("button", { name: "Tasks in progress", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("status", { name: "Loading selected model" }),
  ).toHaveCount(0);
  phase = "error";
  await expect(page.locator(".composer-footnote")).toContainText(
    "Model preparation failed",
  );
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue(
    "I can write while loading",
  );
});
