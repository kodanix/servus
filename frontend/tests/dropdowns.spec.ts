import { goTo } from "./nav-helpers";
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

async function openPictures(page: Page, name: string) {
  await page.request.post("/api/projects", {
    headers: { "X-Servus-Client": "1" },
    data: { name },
  });
  await page.route("**/api/models", (route) => route.fulfill({ json: models }));
  await page.goto("/");
  await goTo(page, "Create");
  await page.getByRole("button", { name: `Open ${name}`, exact: true }).click();
}

async function openModels(page: Page) {
  await page.route("**/api/models", (route) => route.fulfill({ json: models }));
  await page.goto("/");
  await goTo(page, "Models");
}

test("select keyboard navigation, typeahead, selection and outside dismissal", async ({
  page,
}) => {
  await openPictures(page, "Dropdown pictures");
  const quality = page.getByRole("combobox", { name: "Quality" });
  await quality.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(quality).toHaveText("Best quality");
  await expect(quality).toBeFocused();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await quality.click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Home");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(quality).toHaveText("Best quality");
  await expect(quality).toBeFocused();
  await chooseOption(quality, "quick");
  await expect(quality).toHaveText("Quick draft");
  await quality.click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await expect(
    page.getByRole("option", { name: "Quick draft", exact: true }),
  ).toBeFocused();
  await page.keyboard.type("bal");
  await expect(
    page.getByRole("option", { name: "Balanced", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(quality).toHaveText("Balanced");
  await quality.click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.getByRole("heading", { name: "Dropdown pictures" }).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(page.locator("select, datalist")).toHaveCount(0);
});

test("dialog menus stay clickable and Escape closes the menu before the dialog", async ({
  page,
}) => {
  await openModels(page);
  await page
    .getByRole("button", { name: "Use my own model", exact: true })
    .click();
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

test("long menus scroll within mobile viewport and automation multi-select preserves choices", async ({
  page,
}) => {
  await openPictures(page, "Long list pictures");
  await page.setViewportSize({ width: 390, height: 844 });
  const picker = page.getByRole("combobox", { name: "Model", exact: true });
  await picker.click();
  const list = page.getByRole("listbox");
  await expect(list).toBeVisible();
  expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(
    true,
  );
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(picker).toHaveText("Studio model 35");
  await picker.click();
  await expect(
    page.getByRole("option", { name: "Studio model 35", exact: true }),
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
  await goTo(page, "Automations");
  await page.getByRole("button", { name: /^Organize my models/ }).click();
  await page
    .locator(".react-flow__node")
    .filter({ hasText: "Model library" })
    .click();
  const multi = page.getByRole("combobox", { name: "Automation models" });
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
  await goTo(page, "Add-ons");
  await page.getByRole("button", { name: "New skill", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByText("More options", { exact: true })
    .click();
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
