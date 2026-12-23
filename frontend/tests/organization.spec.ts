import { goTo } from "./nav-helpers";
import { test, expect, venvPython } from "./fixtures";
import { execFileSync } from "node:child_process";

const headers = { "X-Servus-Client": "1" };

test("rename, archive and restore a project without losing its draft", async ({
  page,
}) => {
  const created = await (
    await page.request.post("/api/projects", {
      headers,
      data: { name: "Organize this" },
    })
  ).json();
  await page.goto("/");
  await goTo(page, "Create");
  await page
    .getByRole("button", { name: "Open Organize this", exact: true })
    .click();
  await page.locator("#prompt").fill("Keep my unfinished idea");
  await page
    .getByRole("button", { name: "Project settings", exact: true })
    .click();
  await page.getByLabel("Project name").fill("Renamed project");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Renamed project", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Project settings", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Archive project", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Your projects", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open Renamed project", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Project list options", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Archived projects" }).click();
  await page
    .getByRole("button", { name: "Options for Renamed project", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await page
    .getByRole("button", { name: "Restore project", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Project list options", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Back to active projects" }).click();
  await page
    .getByRole("button", { name: "Open Renamed project", exact: true })
    .click();
  await expect(page.locator("#prompt")).toHaveValue("Keep my unfinished idea");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Renamed project", exact: true }),
  ).toBeVisible();
  const projects = await (await page.request.get("/api/projects")).json();
  expect(projects.find((p: { id: string }) => p.id === created.id).folder).toBe(
    created.folder,
  );
});

test("image favorites persist through reload and update the filtered gallery", async ({
  page,
}) => {
  const project = await (
    await page.request.post("/api/projects", {
      headers,
      data: { name: "Favorite validation" },
    })
  ).json();
  const system = await (await page.request.get("/api/system")).json();
  // Seed tiny test images in the isolated test catalogue; no production test endpoint.
  execFileSync(
    venvPython,
    [
      "-c",
      `
import sys
from pathlib import Path
from PIL import Image
from servus.core.config import Settings
from servus.infrastructure.persistence.store import Store
from servus.modules.images.repository import ImageRepository
store = Store(Settings(data_dir=Path(sys.argv[1]), projects_dir=Path(sys.argv[2])))
for index, color in enumerate(['navy', 'orange']):
    ImageRepository(store).save(sys.argv[3], Image.new('RGB', (64, 64), color), {
        'prompt': 'Test image ' + str(index), 'negative_prompt': '', 'model_name': 'Test fixture',
        'seed': index, 'seconds': 0, 'settings': {'width':64,'height':64,'num_inference_steps':1,'guidance_scale':1},
        'request': {'model_id':'fixture','prompt':'test','aspect':'square','quality':'quick','count':1,'seed':index}})
store.close()
`,
      system.data_dir,
      system.projects_dir,
      project.id,
    ],
    { windowsHide: true },
  );
  await page.goto("/");
  await goTo(page, "Create");
  await page
    .getByRole("button", { name: "Open Favorite validation", exact: true })
    .click();
  await expect(page.locator(".image-tile")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Add to favorites", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("button", { name: "Remove from favorites", exact: true }),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "Favorites", exact: true }).click();
  await expect(page.locator(".image-tile")).toHaveCount(1);
  await page.reload();
  await page.getByRole("button", { name: "Favorites", exact: true }).click();
  await expect(page.locator(".image-tile")).toHaveCount(1);
  await page.locator(".image-card").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Remove from favorites", exact: true })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Add to favorites", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("No favorites yet")).toBeVisible();
  await page
    .getByRole("button", { name: "Show all pictures", exact: true })
    .click();
  await expect(page.locator(".image-tile")).toHaveCount(2);
});

test("model labels are shown and searchable on desktop and mobile", async ({
  page,
}) => {
  // Browser filtering uses fixed API fixtures; metadata detection has backend integration coverage.
  const local = (id: string, name: string) => ({
    id,
    name,
    family: "sd",
    kind: "lora",
    source: "local",
    repo: null,
    license: "User supplied",
    path: "fixture",
    labels: [
      { name: "SD 1.x", category: "family", source: "detected" },
      { name: "LoRA", category: "kind", source: "detected" },
    ],
  });
  const models = [
    {
      id: "one",
      name: "Orange picture",
      family: "sdxl",
      kind: "model",
      source: "huggingface",
      repo: "test/orange",
      license: "mit",
      path: "fixture",
      labels: [
        { name: "SDXL", category: "family", source: "detected" },
        { name: "illustration", category: "tag", source: "publisher" },
      ],
    },
    // The search field appears once the list is long enough to need it.
    ...["one", "two", "three", "four", "five"].map((name) =>
      local(`local-${name}`, `Local detail ${name}`),
    ),
  ];
  await page.route("**/api/models", (route) => route.fulfill({ json: models }));
  await page.goto("/");
  await goTo(page, "Models");
  const rows = page.locator(".model-row");
  await expect(rows).toHaveCount(6);
  await expect(page.locator(".model-label.publisher")).toContainText(
    "illustration",
  );
  const search = page.getByRole("textbox", { name: "Search models" });
  await search.fill("illustration");
  await expect(rows.locator("h3")).toHaveText(["Orange picture"]);
  await search.fill("lora");
  await expect(rows).toHaveCount(5);
  await search.fill("nothing like this");
  await expect(rows).toHaveCount(0);
  await expect(
    page.getByText("No model has that name.", { exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await search.fill("detail two");
  await expect(rows.locator("h3")).toHaveText(["Local detail two"]);
  await expect(search).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
