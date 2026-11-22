import { test, expect, type Page } from "./fixtures";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { chooseOption } from "./select-helper";

const headers = { "X-Servus-Client": "1" };
async function project(page: Page, name: string) {
  const response = await page.request.post("/api/projects", {
    headers,
    data: { name },
  });
  expect(response.ok()).toBeTruthy();
  return response.json();
}

test("Chat leads navigation, Activity is archived, and workspace controls remain reachable", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("servus.page", "activity"),
  );
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await expect(nav.locator(".nav-item")).toHaveCount(7);
  await expect(
    nav.getByRole("button", { name: "Search Ctrl K" }),
  ).toBeVisible();
  const labels = await nav.locator(".nav-item").allTextContents();
  expect(
    labels.map((value) =>
      value.replace(/[0-9]/g, "").replace("BETA", "").trim(),
    ),
  ).toEqual([
    "Chat",
    "Projects",
    "Tasks",
    "Train",
    "Automation",
    "Models",
    "Extensions",
  ]);
  await expect(
    nav.getByRole("button", { name: "Chat", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".breadcrumbs")).toHaveCount(0);
  await expect(
    nav.getByRole("button", { name: "Activity", exact: true }),
  ).toHaveCount(0);
  await expect(
    nav.getByRole("button", { name: "Insights", exact: true }),
  ).toHaveCount(0);
  const insights = page.locator(".sidebar").getByRole("button", {
    name: "Insights",
    exact: true,
  });
  const settings = page.getByRole("button", {
    name: "App settings",
    exact: true,
  });
  await expect(insights).toContainText("Running locally");
  await insights.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Insights", exact: true }),
  ).toBeVisible();
  await expect(insights).toHaveAttribute("aria-current", "page");
  for (const [width, height] of [
    [1440, 900],
    [900, 700],
    [800, 700],
    [800, 600],
    [390, 844],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(insights).toBeInViewport();
    await expect(settings).toBeInViewport();
    const deviceBox = (await insights.boundingBox())!;
    const settingsBox = (await settings.boundingBox())!;
    if (width > 650)
      expect(deviceBox.y + deviceBox.height).toBeLessThanOrEqual(settingsBox.y);
    else
      expect(deviceBox.x + deviceBox.width).toBeLessThanOrEqual(settingsBox.x);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await settings.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await insights.click();
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("tab", { name: "Workspace tools" }).click();
  await expect(
    page.getByRole("heading", { name: "Move the model library" }),
  ).toBeVisible();
  await page.getByText("Archived pages", { exact: true }).click();
  await page.getByRole("button", { name: "Open archived Activity" }).click();
  await expect(
    page.getByRole("heading", { name: "Activity (archived)", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to Workspace tools" }).click();
  await expect(
    page.getByRole("tab", { name: "Workspace tools" }),
  ).toHaveAttribute("aria-selected", "true");
});

test("project selection respects filters and supports archive, restore and confirmed bulk deletion", async ({
  page,
}) => {
  const first = await project(page, "Bulk Alpha"),
    second = await project(page, "Bulk Beta");
  const keep = await project(page, "Other project kept");
  await page.goto("/");
  await page.getByRole("button", { name: /^Projects/ }).click();
  await page.getByLabel("Search projects").fill("Bulk ");
  await chooseOption(page.getByLabel("Sort projects"), "name");
  await page
    .getByRole("button", { name: "Select projects", exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: "Select project Bulk Alpha", exact: true })
    .check();
  await expect(
    page.getByRole("region", { name: "Bulk actions" }),
  ).toContainText("1 selected");
  await page.getByLabel("Search projects").fill("Bulk B");
  await expect(
    page.getByRole("region", { name: "Bulk actions" }),
  ).toContainText("0 selected");
  await page.getByLabel("Search projects").fill("Bulk ");
  await page
    .getByRole("button", { name: "Select all shown", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Archive selected", exact: true })
    .click();
  await expect(
    page.getByRole("article").filter({ hasText: "Bulk " }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: /^Archived/ }).click();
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
  await page.getByRole("button", { name: /^Active/ }).click();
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
    path.resolve("../.venv/Scripts/python.exe"),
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
  await page.getByRole("button", { name: /^Projects/ }).click();
  await page
    .getByRole("button", { name: "Open QoL image gallery", exact: true })
    .click();
  await expect(page.locator(".image-tile")).toHaveCount(3);
  await page
    .getByRole("button", { name: "Select images", exact: true })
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
  await page.getByLabel("Search images").fill("no such scene");
  await expect(
    page.getByRole("heading", { name: "No images match your search" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Show all images" }).click();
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
