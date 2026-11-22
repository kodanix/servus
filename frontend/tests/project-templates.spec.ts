import { test, expect } from "./fixtures";
import AxeBuilder from "@axe-core/playwright";

for (const theme of ["dark", "light"]) {
  test(`${theme} template picker and audio workspace are readable, responsive and persistent`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("**/api/catalog", async (route) => {
      const response = await route.fetch();
      const catalogue = await response.json();
      catalogue.preferences.auto_refresh = false;
      await route.fulfill({ response, json: catalogue });
    });
    await page.addInitScript(
      (value) => localStorage.setItem("servus.theme", value),
      theme,
    );
    await page.goto("/");
    await page.getByRole("button", { name: /^Projects/ }).click();
    await page
      .getByRole("button", { name: "New project", exact: true })
      .first()
      .click();
    const dialog = page.getByRole("dialog", {
      name: "New project",
      exact: true,
    });
    await expect(dialog.getByRole("radio")).toHaveCount(4);
    await dialog
      .getByRole("radio", { name: "Text to image", exact: true })
      .focus();
    await page.keyboard.press("ArrowRight");
    await expect(
      dialog.getByRole("radio", { name: "Speech to text", exact: true }),
    ).toBeChecked();
    await expect(dialog).toContainText(
      "Built-in transcription is not available yet",
    );
    await dialog.getByText("More options", { exact: true }).click();
    await dialog
      .getByLabel("Project brief (optional)")
      .fill("Summarize interview recordings");
    await dialog
      .getByLabel("Project name", { exact: true })
      .fill(`Interview ${theme}`);
    expect(
      (
        await new AxeBuilder({ page })
          .include(".modal")
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: `../artifacts/project-templates-${theme}.png`,
      fullPage: true,
    });
    await dialog
      .getByRole("button", { name: "Create project", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Audio setup required", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".project-folder-list")).toContainText(
      "inputs/audio/",
    );
    await expect(page.locator(".project-folder-list")).toContainText(
      "outputs/transcripts/",
    );
    await expect(page.locator(".project-brief")).toHaveText(
      "Summarize interview recordings",
    );
    await page.reload();
    await expect(
      page.getByRole("heading", { name: `Interview ${theme}`, exact: true }),
    ).toBeVisible();
    expect(
      (
        await new AxeBuilder({ page })
          .include(".project-overview")
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    await page.screenshot({
      path: `../artifacts/project-audio-${theme}.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "Edit brief", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("textbox", { name: "Project brief", exact: true })
      .fill("Updated project goal");
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(page.locator(".project-brief")).toHaveText(
      "Updated project goal",
    );
    await page
      .getByRole("button", { name: "Explore models", exact: true })
      .click();
    await expect(
      page.getByRole("combobox", { name: "Database task", exact: true }),
    ).toContainText("Speech to text");
    const project = (
      await (await page.request.get("/api/projects")).json()
    ).find((item: { name: string }) => item.name === `Interview ${theme}`);
    expect(project.template_id).toBe("speech-to-text");
    expect(project.brief).toBe("Updated project goal");
    expect(
      (await (await page.request.get("/api/jobs")).json()).filter(
        (job: { project_id: string }) => job.project_id === project.id,
      ),
    ).toEqual([]);
  });
}

test("custom and voice projects have tailored folders and can use the existing tools", async ({
  page,
}) => {
  await page.goto("/");
  for (const [title, name, folder] of [
    ["Custom", "Custom workspace", "inputs/"],
    ["Text to speech", "Voice workspace", "outputs/audio/"],
  ]) {
    await page.getByRole("button", { name: /^Projects/ }).click();
    await page
      .getByRole("button", { name: "New project", exact: true })
      .first()
      .click();
    await page.getByRole("radio", { name: title, exact: true }).check();
    await page.getByLabel("Project name", { exact: true }).fill(name);
    await page
      .getByRole("button", { name: "Create project", exact: true })
      .click();
    await expect(page.locator(".project-folder-list")).toContainText(folder);
    await page
      .getByRole("button", { name: "Set up workspace", exact: true })
      .click();
    await expect(
      page.getByRole("button", {
        name: "Create your first workspace",
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole("navigation", { name: "Project sections" })
      .getByRole("button", { name: "Images", exact: true })
      .click();
    await expect(page.locator("#prompt")).toBeVisible();
  }
  await page.getByRole("button", { name: /^Projects/ }).click();
  await page
    .getByRole("combobox", { name: "Filter project templates" })
    .click();
  await page.getByRole("option", { name: "Custom", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Open Custom workspace", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open Voice workspace", exact: true }),
  ).toHaveCount(0);
});

test("template load failure offers retry, and narrow picker stays within the dialog", async ({
  page,
}) => {
  await page.route("**/api/projects/templates", (route) =>
    route.fulfill({
      status: 503,
      json: { detail: "Temporary template outage" },
    }),
  );
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  await page.getByRole("button", { name: /^Projects/ }).click();
  await page
    .getByRole("button", { name: "New project", exact: true })
    .first()
    .click();
  await page.getByLabel("Project name", { exact: true }).fill("Retry template");
  await expect(
    page.getByRole("button", { name: "Create project", exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Temporary template outage",
  );
  await page.unroute("**/api/projects/templates");
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("radio")).toHaveCount(4);
  await expect(
    page.getByRole("button", { name: "Create project", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Create project", exact: true }),
  ).toBeInViewport({ ratio: 1 });
  expect(
    await page
      .getByRole("dialog")
      .evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const projects = await (await page.request.get("/api/projects")).json();
  expect(
    projects.some(
      (project: { name: string }) => project.name === "Retry template",
    ),
  ).toBe(false);
});

test("an older server gives an actionable restart message instead of Not Found", async ({
  page,
}) => {
  await page.route("**/api/projects/templates", (route) =>
    route.fulfill({ status: 404, json: { detail: "Not Found" } }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: /^Projects/ }).click();
  await page
    .getByRole("button", { name: "New project", exact: true })
    .first()
    .click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Restart Servus",
  );
  await expect(page.getByRole("dialog").getByRole("alert")).not.toContainText(
    "Not Found",
  );
  await expect(
    page.getByRole("button", { name: "Create project", exact: true }),
  ).toBeDisabled();
});
