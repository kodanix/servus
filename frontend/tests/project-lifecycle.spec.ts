import { goTo } from "./nav-helpers";
import { test, expect, venvPython, type Page } from "./fixtures";
import { execFileSync } from "node:child_process";

const headers = { "X-Servus-Client": "1" };

async function showArchived(page: Page) {
  await page
    .getByRole("button", { name: "Project list options", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Archived projects" }).click();
  await expect(
    page.getByRole("heading", { name: "Archived projects", exact: true }),
  ).toBeVisible();
}

for (const archived of [false, true]) {
  test(`permanent deletion of an ${archived ? "archived" : "active"} project keeps its model`, async ({
    page,
  }) => {
    const project = await (
      await page.request.post("/api/projects", {
        headers,
        data: {
          name: archived ? "Delete archived fixture" : "Delete active fixture",
        },
      })
    ).json();
    const system = await (await page.request.get("/api/system")).json();
    const modelId = `preserved-${project.id}`;
    execFileSync(
      venvPython,
      [
        "-c",
        `
import sys
from pathlib import Path
from servus.core.config import Settings
from servus.infrastructure.persistence.store import Store
store=Store(Settings(data_dir=Path(sys.argv[1]), projects_dir=Path(sys.argv[2])))
folder=Path(sys.argv[3])
weights=folder/'trained.safetensors'
weights.write_bytes(b'preserve model fixture')
(folder/'notes.txt').write_text('delete this project file')
store.put('model', {'id':sys.argv[4], 'name':'Project model fixture', 'path':str(weights), 'kind':'lora', 'family':'sdxl', 'format':'single', 'license':'MIT', 'source':'training', 'repo':None, 'labels':[], 'custom_labels':[], 'collections':[]})
store.close()
`,
        system.data_dir,
        system.projects_dir,
        project.folder,
        modelId,
      ],
      { windowsHide: true },
    );
    if (archived)
      await page.request.patch(`/api/projects/${project.id}`, {
        headers,
        data: { archived: true },
      });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await goTo(page, "Create");
    if (archived) {
      await showArchived(page);
      await page
        .getByRole("button", { name: `Options for ${project.name}` })
        .click();
      await page.getByRole("menuitem", { name: "Settings" }).click();
    } else {
      await page
        .getByRole("button", { name: `Open ${project.name}`, exact: true })
        .click();
      await page.locator("#prompt").fill("A draft immediately before deletion");
      await page
        .getByRole("button", { name: "Project settings", exact: true })
        .click();
    }
    await page
      .getByRole("button", { name: "Delete project", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Delete project permanently?",
    });
    await expect(dialog).toContainText("Project model fixture");
    await expect(
      page.getByRole("button", { name: "Delete permanently", exact: true }),
    ).toBeDisabled();
    await page
      .getByLabel("Project name to confirm deletion")
      .fill("wrong name");
    await expect(
      page.getByRole("button", { name: "Delete permanently", exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: "Keep project", exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: "Project settings", exact: true }),
    ).toBeVisible();
    expect(
      (await (await page.request.get("/api/projects")).json()).some(
        (p: { id: string }) => p.id === project.id,
      ),
    ).toBe(true);
    await page
      .getByRole("button", { name: "Delete project", exact: true })
      .click();
    await expect(dialog).toContainText("Project model fixture");
    await page
      .getByLabel("Project name to confirm deletion")
      .fill(project.name);
    if (!archived)
      await page.screenshot({
        path: "../artifacts/project-delete-desktop.png",
        fullPage: true,
      });
    else {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({
        path: "../artifacts/project-delete-mobile.png",
        fullPage: true,
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    await page
      .getByRole("button", { name: "Delete permanently", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    const projects = await (await page.request.get("/api/projects")).json();
    expect(projects.some((p: { id: string }) => p.id === project.id)).toBe(
      false,
    );
    const models = await (await page.request.get("/api/models")).json();
    const kept = models.find((m: { id: string }) => m.id === modelId);
    expect(kept).toBeTruthy();
    execFileSync(
      venvPython,
      [
        "-c",
        "from pathlib import Path; import sys; assert not Path(sys.argv[1]).exists(); assert Path(sys.argv[2]).read_bytes() == b'preserve model fixture'",
        project.folder,
        kept.path,
      ],
      { windowsHide: true },
    );
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Your projects", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => localStorage.getItem("servus.project")),
    ).not.toBe(project.id);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("restore and open retains all generation parameters and the latest unsaved edit", async ({
  page,
}) => {
  const project = await (
    await page.request.post("/api/projects", {
      headers,
      data: { name: "Restore full setup" },
    })
  ).json();
  const draft = {
    model_id: "",
    prompt: "Original",
    negative_prompt: "haze",
    aspect: "portrait",
    quality: "best",
    count: 3,
    seed: 7319,
    lora_id: null,
    lora_strength: 1.2,
  };
  await page.request.put(`/api/projects/${project.id}/draft`, {
    headers,
    data: draft,
  });
  await page.goto("/");
  await goTo(page, "Create");
  await page
    .getByRole("button", { name: "Open Restore full setup", exact: true })
    .click();
  // Archive immediately after typing, without waiting for the debounce timer.
  await page.locator("#prompt").fill("The very latest idea");
  await page
    .getByRole("button", { name: "Project settings", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Archive project", exact: true })
    .click();
  await showArchived(page);
  await page
    .getByRole("button", { name: "Options for Restore full setup" })
    .click();
  await page.getByRole("menuitem", { name: "Restore and open" }).click();
  await expect(page.locator("#prompt")).toHaveValue("The very latest idea");
  await expect(
    page.getByRole("combobox", { name: "Quality", exact: true }),
  ).toHaveText("Best quality");
  await expect(
    page
      .getByRole("group", { name: "How many?" })
      .getByRole("button", { name: "3", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Tall", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  const restored = (
    await (await page.request.get("/api/projects")).json()
  ).find((p: { id: string }) => p.id === project.id);
  expect(restored.draft).toMatchObject({
    ...draft,
    prompt: "The very latest idea",
    model_id: restored.draft.model_id,
  });
  expect(restored.archived).toBe(false);
  expect(restored.folder).toBe(project.folder);
  await page.reload();
  await expect(page.locator("#prompt")).toHaveValue("The very latest idea");
});
