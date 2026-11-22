import { test, expect } from "./fixtures";
import type { Page } from "./fixtures";
import { chooseOption } from "./select-helper";

const models = Array.from({ length: 35 }, (_, i) => ({
  id: `dropdown-${i}`,
  name: `Studio model ${String(i + 1).padStart(2, "0")}`,
  family: "sdxl",
  kind: "model",
  source: "local",
  repo: null,
  license: "mit",
  path: "fixture",
  labels: [
    {
      name: `Style ${String(i + 1).padStart(2, "0")}`,
      category: "tag",
      source: "custom",
    },
  ],
}));

async function openModels(page: Page) {
  await page.route("**/api/models", (route) => route.fulfill({ json: models }));
  await page.goto("/");
  await page.getByRole("button", { name: /^Models/ }).click();
}

test("select keyboard navigation, typeahead, selection and outside dismissal", async ({
  page,
}) => {
  await openModels(page);
  const architecture = page.getByRole("combobox", {
    name: "Model architecture",
  });
  await architecture.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(architecture).toHaveText("FLUX.1");
  await expect(architecture).toBeFocused();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await architecture.click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Home");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(architecture).toHaveText("FLUX.1");
  await expect(architecture).toBeFocused();
  await chooseOption(architecture, "");
  await expect(architecture).toHaveText("All architectures");
  const source = page.getByRole("combobox", { name: "Model source" });
  await source.click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await expect(
    page.getByRole("option", { name: "All sources", exact: true }),
  ).toBeFocused();
  await page.keyboard.type("local");
  await expect(
    page.getByRole("option", { name: "Local files", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(source).toHaveText("Local files");
  await source.click();
  await page.getByRole("heading", { name: "Your models", exact: true }).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(page.locator("select, datalist")).toHaveCount(0);
});

test("dialog menus stay clickable and Escape closes the menu before the dialog", async ({
  page,
}) => {
  await openModels(page);
  await page.getByRole("button", { name: "Add model", exact: true }).click();
  await page.getByRole("button", { name: "Local files", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const family = dialog.getByRole("combobox", {
    name: "Model family",
    exact: true,
  });
  await family.click();
  await expect(
    dialog.getByRole("option", { name: "SDXL", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    animations: "disabled",
    path: "../artifacts/dropdowns-dialog-desktop.png",
  });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(family).toBeFocused();
  await chooseOption(family, "sdxl");
  await expect(family).toHaveText("SDXL");
  await page.setViewportSize({ width: 390, height: 844 });
  await family.click();
  const bounds = await page.getByRole("listbox").boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(844);
  await page.screenshot({
    animations: "disabled",
    path: "../artifacts/dropdowns-dialog-mobile.png",
  });
  await page.getByRole("option", { name: "FLUX.1", exact: true }).click();
  await expect(family).toHaveText("FLUX.1");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("long menus scroll within mobile viewport and workflow multi-select preserves choices", async ({
  page,
}) => {
  await openModels(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const tags = page.getByRole("combobox", { name: "Model tag" });
  await tags.click();
  const list = page.getByRole("listbox");
  await expect(list).toBeVisible();
  expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(
    true,
  );
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(tags).toHaveText("Style 35");
  await tags.click();
  await expect(
    page.getByRole("option", { name: "Style 35", exact: true }),
  ).toBeInViewport();
  await page.screenshot({
    animations: "disabled",
    path: "../artifacts/dropdowns-list-mobile.png",
  });
  await page.keyboard.press("Escape");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: /^Automation/ }).click();
  await page
    .locator(".react-flow__node")
    .filter({ hasText: "Model library" })
    .click();
  const multi = page.getByRole("combobox", { name: "Workflow models" });
  await expect(multi).toHaveText("All installed models");
  await multi.click();
  for (const name of ["Studio model 01", "Studio model 02"]) {
    await page.getByRole("option", { name, exact: true }).click();
    await expect(
      page.getByRole("option", { name, exact: true }),
    ).toHaveAttribute("aria-selected", "true");
  }
  await page.keyboard.press("Escape");
  await expect(multi).toContainText("Studio model 01, Studio model 02");
  await page.getByRole("button", { name: "Use all installed models" }).click();
  await expect(multi).toHaveText("All installed models");
});

test("collection suggestions support selection and preserve arbitrary new names", async ({
  page,
}) => {
  await page.route("**/api/extensions", (route) =>
    route.fulfill({
      json: {
        skills: [
          {
            id: "dropdown-skill",
            name: "Writing helper",
            group: "Writing",
            description: "A fixture",
            content: "Write clearly.",
            enabled: false,
            model_ids: [],
            tags: [],
          },
        ],
        models: [],
        connections: [],
        events: [],
        approvals: [],
      },
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Extensions", exact: true }).click();
  await page.getByRole("button", { name: "New skill", exact: true }).click();
  const field = page.getByRole("combobox", { name: "Extension collection" });
  await field.fill("Wri");
  await page.getByRole("option", { name: "Writing", exact: true }).click();
  await expect(field).toHaveValue("Writing");
  await field.fill("My new collection");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(field).toHaveValue("My new collection");
  await page.getByLabel("Extension tags").click();
  await expect(field).toHaveValue("My new collection");
  await expect(page.locator("datalist")).toHaveCount(0);
});
