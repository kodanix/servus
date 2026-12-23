import { goTo } from "./nav-helpers";
import { test, expect, type Page, venvPython } from "./fixtures";
import { execFileSync } from "node:child_process";

const headers = { "X-Servus-Client": "1" };
async function project(page: Page, name: string) {
  const response = await page.request.post("/api/projects", {
    headers,
    data: { name },
  });
  expect(response.ok()).toBeTruthy();
  return response.json();
}

test("Chat leads navigation, Activity moved to Performance, and workspace controls remain reachable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("servus.page", "activity");
    }
  });
  await page.route("**/api/models", (route) =>
    route.fulfill({
      json: [
        {
          id: "navigation-model",
          name: "Navigation model",
          family: "sdxl",
          kind: "model",
          source: "local",
          license: "mit",
          labels: [],
        },
      ],
    }),
  );
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  const sidebar = page.locator(".sidebar");
  await expect(
    sidebar.getByRole("button", { name: "Search workspace" }),
  ).toBeVisible();
  await expect(nav.getByRole("button")).toHaveText([
    "Chat",
    "Create",
    "Files",
    "Models",
    "More",
  ]);
  await expect(
    nav.getByRole("button", { name: "Chat", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".breadcrumbs")).toHaveCount(0);
  await nav.getByRole("button", { name: "More", exact: true }).click();
  await expect(nav.getByRole("button")).toHaveText([
    "Chat",
    "Create",
    "Files",
    "Models",
    "More",
    "Tasks",
    "Automations",
    "Train",
    "Add-ons",
    "Performance",
  ]);
  const performance = nav.getByRole("button", {
    name: "Performance",
    exact: true,
  });
  const status = page.locator(".status-card");
  const settings = page.getByRole("button", {
    name: "App settings",
    exact: true,
  });
  await expect(status).toContainText("Ready");
  await status.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Performance", exact: true }),
  ).toBeVisible();
  await expect(performance).toHaveAttribute("aria-current", "page");
  const menu = page.getByRole("button", { name: "Open menu", exact: true });
  for (const [width, height] of [
    [1440, 900],
    [900, 700],
    [800, 700],
    [800, 600],
    [390, 844],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height });
    if (await menu.isVisible()) await menu.click();
    await expect(status).toBeInViewport({ ratio: 1 });
    await expect(settings).toBeInViewport({ ratio: 1 });
    const statusBox = (await status.boundingBox())!;
    const settingsBox = (await settings.boundingBox())!;
    expect(statusBox.x + statusBox.width).toBeLessThanOrEqual(settingsBox.x);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await settings.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await status.click();
    await expect(
      page.getByRole("heading", { name: "Performance", exact: true }),
    ).toBeVisible();
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("tab", { name: "History", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "History", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await settings.click();
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("button", { name: "Storage", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Move your models to another drive" }),
  ).toBeVisible();
});

test("project selection respects filters and supports archive, restore and confirmed bulk deletion", async ({
  page,
}) => {
  const first = await project(page, "Bulk Alpha"),
    second = await project(page, "Bulk Beta");
  const keep = await project(page, "Other project kept");
  // Search appears once there is something to search through.
  for (const name of ["Kept two", "Kept three", "Kept four", "Kept five"])
    await project(page, name);
  const projectOption = async (name: string) => {
    await page
      .getByRole("button", { name: "Project list options", exact: true })
      .click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  await page.goto("/");
  await goTo(page, "Create");
  await page.getByRole("textbox", { name: "Search projects" }).fill("Bulk ");
  await projectOption("Name A–Z");
  await projectOption("Select projects");
  await page
    .getByRole("checkbox", { name: "Select project Bulk Alpha", exact: true })
    .check();
  await expect(
    page.getByRole("region", { name: "Bulk actions" }),
  ).toContainText("1 selected");
  await page.getByRole("textbox", { name: "Search projects" }).fill("Bulk B");
  await expect(
    page.getByRole("region", { name: "Bulk actions" }),
  ).toContainText("0 selected");
  await page.getByRole("textbox", { name: "Search projects" }).fill("Bulk ");
  await page
    .getByRole("button", { name: "Select all shown", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Archive selected", exact: true })
    .click();
  await expect(
    page.getByRole("article").filter({ hasText: "Bulk " }),
  ).toHaveCount(0);
  await projectOption("Archived projects");
  await expect(
    page.getByRole("article").filter({ hasText: "Bulk " }),
  ).toHaveCount(2);
  await page
    .getByRole("button", { name: "Select all shown", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Restore selected", exact: true })
    .click();
  await expect(
    page.getByRole("article").filter({ hasText: "Bulk " }),
  ).toHaveCount(0);
  await projectOption("Back to active projects");
  await page.getByRole("textbox", { name: "Search projects" }).fill("Bulk ");
  await page
    .getByRole("button", { name: "Select all shown", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Delete selected", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(first.folder);
  await expect(
    dialog.getByRole("button", { name: "Delete permanently" }),
  ).toBeDisabled();
  await dialog.getByLabel("Bulk deletion confirmation").fill("DELETE 2");
  await dialog.getByRole("button", { name: "Delete permanently" }).click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(async () => {
      const rows = await (await page.request.get("/api/projects")).json();
      return rows.filter((r: { id: string }) =>
        [first.id, second.id].includes(r.id),
      ).length;
    })
    .toBe(0);
  expect(
    (await (await page.request.get("/api/projects")).json()).some(
      (r: { id: string }) => r.id === keep.id,
    ),
  ).toBe(true);
});

test("image bulk favorite, unfavorite, ZIP download and permanent deletion preserve the remaining image", async ({
  page,
}) => {
  const system = await (await page.request.get("/api/system")).json();
  expect(system.data_dir).toContain("artifacts");
  const created = await project(page, "QoL image gallery");
  execFileSync(
    venvPython,
    [
      "-c",
      `
import sys
from pathlib import Path
from PIL import Image
from servus.infrastructure.persistence.store import Store
from servus.modules.images.repository import ImageRepository
from servus.core.config import Settings
s=Store(Settings(data_dir=Path(sys.argv[1]),projects_dir=Path(sys.argv[2])))
for i in range(3): ImageRepository(s).save(sys.argv[3],Image.new('RGB',(64,64),'orange'),{'prompt':'Orange scene '+str(i),'model_name':'Fixture','settings':{'width':64,'height':64},'seed':i,'seconds':1,'request':{'prompt':'Orange scene '+str(i)}})
s.close()
`,
      system.data_dir,
      system.projects_dir,
      created.id,
    ],
    { windowsHide: true },
  );
  await page.goto("/");
  await goTo(page, "Create");
  await page
    .getByRole("button", { name: "Open QoL image gallery", exact: true })
    .click();
  await expect(page.locator(".image-tile")).toHaveCount(3);
  await page
    .getByRole("textbox", { name: "Search pictures" })
    .fill("no such scene");
  await expect(
    page.getByRole("heading", { name: "No picture found" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Show all pictures" }).click();
  await expect(page.locator(".image-tile")).toHaveCount(3);
  await page
    .getByRole("button", { name: "Picture list options", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Select pictures", exact: true })
    .click();
  const checks = page.getByRole("checkbox", { name: /^Select image / });
  const bulkActions = page.getByRole("region", { name: "Bulk actions" });
  await checks.nth(0).check();
  await checks.nth(1).click({ modifiers: ["Shift"] });
  await expect(
    page.getByRole("region", { name: "Bulk actions" }),
  ).toContainText("2 selected");
  await page
    .getByRole("button", { name: "Favorite selected", exact: true })
    .click();
  await expect(
    page.locator(".image-tile .favorite-button.is-favorite"),
  ).toHaveCount(2);
  await expect(bulkActions).toHaveAttribute("aria-busy", "false");
  await expect(bulkActions).toContainText("0 selected");
  await checks.nth(0).check();
  await checks.nth(1).check();
  await page
    .getByRole("button", { name: "Unfavorite selected", exact: true })
    .click();
  await expect(
    page.locator(".image-tile .favorite-button.is-favorite"),
  ).toHaveCount(0);
  await expect(bulkActions).toHaveAttribute("aria-busy", "false");
  await expect(bulkActions).toContainText("0 selected");
  await checks.nth(0).check();
  await checks.nth(1).check();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download selected", exact: true })
    .click();
  expect((await download).suggestedFilename()).toBe("servus-images.zip");
  await page
    .getByRole("button", { name: "Delete selected", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByLabel("Bulk deletion confirmation")
    .fill("DELETE 2");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete permanently" })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".image-tile")).toHaveCount(1);
  expect(
    (
      await (
        await page.request.get(`/api/projects/${created.id}/outputs`)
      ).json()
    ).length,
  ).toBe(1);
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.screenshot({
    path: "../artifacts/bulk-images-mobile.png",
    fullPage: true,
  });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "Bulk actions" })).toHaveCount(
    0,
  );
});
