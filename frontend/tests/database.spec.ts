import { goTo } from "./nav-helpers";
import { test, expect } from "./fixtures";
import { chooseOption } from "./select-helper";
import AxeBuilder from "@axe-core/playwright";

const taskLabels: Record<string, string> = {
  "text-generation": "Text & chat",
  "text-to-image": "Image generation",
  "text-to-speech": "Text to speech",
  "automatic-speech-recognition": "Speech to text",
  "image-text-to-text": "Vision & chat",
};

const makeModel = (
  repo: string,
  task: string,
  score: number | null,
  runner: string | null = "text",
) => ({
  id: repo,
  repo,
  name: repo.split("/")[1],
  task,
  task_label: taskLabels[task] || task,
  tags: [task, "local"],
  license: "apache-2.0",
  formats: ["safetensors"],
  parameters: 600_000_000,
  downloads: 1234,
  download_bytes: runner ? 1024 ** 3 : null,
  weight_bytes: 1024 ** 3,
  repository_bytes: 1024 ** 3,
  size_kind: "Selected import files",
  updated_at: "2026-11-16T12:00:00Z",
  refreshed_at: "2026-11-16T12:00:00Z",
  revision: "a".repeat(40),
  source_url: `https://huggingface.co/${repo}`,
  gated: false,
  runner,
  family: "qwen3",
  support: runner
    ? "Text import candidate"
    : "This task needs a runner that Servus does not yet provide.",
  fit: {
    status: runner ? "fits" : "unknown",
    recommended: !!runner,
    estimated_bytes: runner ? 2 * 1024 ** 3 : null,
    reason: "Estimated memory fit",
  },
  evaluations:
    score === null
      ? []
      : [
          {
            key: "Example · Test score",
            name: "Test score",
            dataset: "Example",
            value: score,
            verified: false,
            source: "Publisher model card",
          },
        ],
  files: [{ name: "model.safetensors", bytes: 1024 ** 3, selected: !!runner }],
  installed_id: null,
  download_job: null,
});

test("database filters tasks and uncapped quality, displays files, queues compatible downloads", async ({
  page,
}) => {
  const data = {
    items: [
      makeModel("example/Writer", "text-generation", 1250),
      makeModel("example/Voice", "text-to-speech", null, null),
    ],
    tasks: {
      "text-generation": "Text & chat",
      "text-to-speech": "Text to speech",
    },
    preferences: { auto_refresh: false },
    state: {},
    jobs: [],
  };
  await page.route("**/api/catalog", (route) => route.fulfill({ json: data }));
  const imports: unknown[] = [];
  await page.route("**/api/catalog/install", async (route) => {
    imports.push(route.request().postDataJSON());
    await route.fulfill({ status: 202, json: { id: "job" } });
  });
  await page.goto("/");
  await goTo(page, "Models");
  await page.getByRole("tab", { name: "Find more", exact: true }).click();
  await expect(page.getByRole("article")).toHaveCount(2);
  await chooseOption(page.getByLabel("Database task"), "text-to-speech");
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Unrated does not mean a score of zero",
  );
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Download to Servus" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Clear database filters" }).click();
  await page.locator(".catalog-advanced > summary").click();
  await chooseOption(
    page.getByLabel("Quality benchmark"),
    "Example · Test score",
  );
  await page.getByLabel("Minimum quality score").fill("1000");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("1,250");
  await page.getByRole("button", { name: "Download", exact: true }).click();
  expect(imports).toEqual([{ repo: "example/Writer", token: null }]);
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await page.getByText("Files & download sizes (1)").click();
  await expect(page.getByRole("dialog")).toContainText("model.safetensors");
  await page.keyboard.press("Escape");
  for (const width of [1440, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.screenshot({
    path: "../artifacts/database-mobile.png",
    fullPage: true,
  });
});

test("automation text export, step settings, fit and responsive navigation", async ({
  page,
}) => {
  const response = await page.request.post("/api/projects", {
    headers: { "X-Servus-Client": "1" },
    data: { name: "Workflow writing fixture" },
  });
  const project = await response.json();
  const draft = {
    name: "Text export fixture",
    schema_version: 1,
    nodes: [
      {
        id: "input",
        kind: "prompts",
        position: { x: 0, y: 0 },
        config: { prompts: ["First idea", "Second idea"] },
      },
      {
        id: "template",
        kind: "template",
        position: { x: 300, y: 0 },
        config: { template: "Write about {input}" },
      },
      {
        id: "save",
        kind: "save_text",
        position: { x: 600, y: 0 },
        config: { project_id: project.id, filename: "notes" },
      },
    ],
    edges: [
      { id: "a", source: "input", target: "template" },
      { id: "b", source: "template", target: "save" },
    ],
  };
  await page.request.post("/api/automations", {
    headers: { "X-Servus-Client": "1" },
    data: draft,
  });
  await page.goto("/");
  await goTo(page, "Automations");
  await page.getByRole("button", { name: /^Text export fixture/ }).click();
  await page.locator('.react-flow__node[data-id="template"]').click();
  await expect(page.getByLabel("Template", { exact: true })).toHaveValue(
    "Write about {input}",
  );
  const editor = page.locator(".automation-page");
  await editor.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Tidy up the steps" }).click();
  await page.getByRole("button", { name: "Fit View" }).click();
  await editor.getByRole("button", { name: "Start", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Ready to start?" });
  await expect(
    review.getByRole("listitem").filter({ hasText: "Save text to project" }),
  ).toContainText("2");
  await review.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.locator(".flow-current-run .run-status")).toHaveText(
    "Done",
  );
  await page.getByRole("button", { name: "Show results" }).click();
  await page.locator(".run-text-results summary").first().click();
  await expect(page.locator(".run-text-results pre").first()).toHaveText(
    "Write about First idea",
  );
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download text", exact: true })
    .first()
    .click();
  expect((await download).suggestedFilename()).toBe("notes-001.md");
  await page
    .getByRole("button", { name: "All automations", exact: true })
    .click();
  for (const name of [
    "Organize my models",
    "Many pictures at once",
    "Write and save",
    "Better pictures from short ideas",
    "Start empty",
  ])
    await expect(
      page
        .getByRole("region", { name: "New automation" })
        .getByRole("button", { name: new RegExp(name) }),
    ).toBeVisible();
  for (const width of [1440, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const name of [
      "Automations",
      "Models",
      "Create",
      "Files",
      "Chat",
      "Train",
      "Performance",
      "Add-ons",
    ]) {
      await goTo(page, name);
      await expect(page.locator("main")).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${width} ${name}`,
      ).toBe(true);
    }
  }
});

test("an automation step can be opened with the keyboard", async ({ page }) => {
  await page.goto("/");
  await goTo(page, "Automations");
  await page.getByRole("button", { name: /^Write and save/ }).click();
  await page.locator(".react-flow__node").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".flow-step.selected")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Remove selected step", exact: true }),
  ).toBeVisible();
});

for (const theme of ["dark", "light"]) {
  test(`${theme} database separates tasks, requirements and actions and fits small screens`, async ({
    page,
  }) => {
    await page.addInitScript(
      (value) => localStorage.setItem("servus.theme", value),
      theme,
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    const data = {
      items: [
        makeModel("Qwen/Everyday-Chat", "text-generation", 1250),
        makeModel("studio/Canvas-Image", "text-to-image", null, "image"),
        makeModel("audio/Voice-Studio", "text-to-speech", null, null),
        {
          ...makeModel(
            "research/Long-Name-Multilingual-Transcription-Model",
            "automatic-speech-recognition",
            null,
            null,
          ),
          weight_bytes: null,
        },
        {
          ...makeModel("vision/Access-Required", "image-text-to-text", null),
          gated: true,
          fit: {
            status: "unknown",
            recommended: false,
            estimated_bytes: null,
            reason: "Memory unknown",
          },
        },
      ],
      tasks: taskLabels,
      preferences: { auto_refresh: false },
      state: {},
      jobs: [],
    };
    await page.route("**/api/catalog", (route) =>
      route.fulfill({ json: data }),
    );
    let rejectPreference = false;
    await page.route("**/api/catalog/preferences", async (route) => {
      if (rejectPreference) {
        await route.fulfill({
          status: 503,
          json: { detail: "Could not save refresh preference" },
        });
        return;
      }
      data.preferences.auto_refresh = route
        .request()
        .postDataJSON().auto_refresh;
      await route.fulfill({ json: data.preferences });
    });
    let imports = 0;
    await page.route("**/api/catalog/install", (route) => {
      imports++;
      return route.fulfill({ status: 202, json: { id: "job" } });
    });
    await page.goto("/");
    await goTo(page, "Models");
    await page.getByRole("tab", { name: "Find more", exact: true }).click();
    const catalog = page.getByRole("region", {
      name: "Model database",
      exact: true,
    });
    await expect(catalog.getByRole("article")).toHaveCount(5);
    const writer = catalog.getByRole("article", {
      name: "Qwen/Everyday-Chat",
      exact: true,
    });
    await expect(writer).toContainText("1.00 GB");
    await expect(writer).toContainText("Working memory ~2.00 GB");
    await expect(writer).toContainText("Recommended for this PC");
    const voice = catalog.getByRole("article", {
      name: "audio/Voice-Studio",
      exact: true,
    });
    await expect(voice).toContainText("Catalog only");
    await expect(
      voice.getByRole("button", { name: "Download", exact: true }),
    ).toHaveCount(0);
    await expect(voice.getByRole("link", { name: "Source" })).toHaveAttribute(
      "href",
      "https://huggingface.co/audio/Voice-Studio",
    );
    const tasks = catalog.getByRole("group", { name: "Browse model tasks" });
    await tasks.getByRole("button", { name: /Text to speech/ }).focus();
    await page.keyboard.press("Enter");
    await expect(
      tasks.getByRole("button", { name: /Text to speech/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(catalog.getByRole("article")).toHaveCount(1);
    await expect(page.getByLabel("Database task")).toContainText(
      "Text to speech",
    );
    await tasks.getByRole("button", { name: /All tasks/ }).click();
    await expect(catalog.getByRole("article")).toHaveCount(5);
    await catalog
      .getByRole("button", { name: "Refresh settings", exact: true })
      .click();
    await catalog.getByLabel("Refresh daily when opened").check();
    await expect.poll(() => data.preferences.auto_refresh).toBe(true);
    const refreshToggle = catalog.getByLabel("Refresh daily when opened");
    await expect(refreshToggle).toBeEnabled();
    rejectPreference = true;
    await refreshToggle.click();
    await expect(catalog.getByRole("alert")).toContainText(
      "Could not save refresh preference",
    );
    await expect(refreshToggle).toBeChecked();
    await expect(refreshToggle).toBeEnabled();
    rejectPreference = false;
    await refreshToggle.uncheck();
    await expect.poll(() => data.preferences.auto_refresh).toBe(false);
    await expect(refreshToggle).toBeEnabled();
    await catalog
      .getByRole("button", { name: "Refresh settings", exact: true })
      .click();
    expect(
      (
        await new AxeBuilder({ page })
          .include(".model-database")
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: `../artifacts/database-refresh-${theme}.png`,
      fullPage: true,
    });
    for (const width of [320, 390, 1024, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${width} database width`,
      ).toBe(true);
      for (const card of await catalog.getByRole("article").all())
        expect(
          await card.evaluate(
            (element) => element.scrollWidth <= element.clientWidth,
          ),
        ).toBe(true);
      if (width === 390)
        await page.screenshot({
          path: `../artifacts/database-refresh-mobile-${theme}.png`,
          fullPage: true,
        });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await catalog
      .getByRole("article", { name: "vision/Access-Required", exact: true })
      .getByRole("button", { name: "Set up access" })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Access-Required",
      exact: true,
    });
    await expect(dialog.getByLabel("Catalog access token")).toBeVisible();
    expect(imports).toBe(0);
    expect(
      (
        await new AxeBuilder({ page })
          .include(".modal")
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: `../artifacts/database-details-${theme}.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 320, height: 720 });
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
  });
}
