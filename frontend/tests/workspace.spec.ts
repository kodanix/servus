import { test, expect } from "./fixtures";

test("create a project, persist a draft, and reopen it", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: /^Projects/ }).click();
  await page
    .getByRole("button", { name: "New project", exact: true })
    .first()
    .click();
  await page.getByLabel("Project name").fill("Browser validation");
  await page
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Browser validation", exact: true }),
  ).toBeVisible();
  await page.locator("#prompt").fill("A quiet lake at dawn");
  await expect
    .poll(async () => {
      const projects = await (await page.request.get("/api/projects")).json();
      return projects.find(
        (item: { name: string }) => item.name === "Browser validation",
      )?.draft.prompt;
    })
    .toBe("A quiet lake at dawn");
  await page.reload();
  await expect(page.locator("#prompt")).toHaveValue("A quiet lake at dawn");
  await expect(
    page.getByRole("button", { name: /Generate image/ }),
  ).toBeDisabled();
  expect(errors).toEqual([]);
});

test("model import gives an actionable error and supports keyboard dismissal", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^Projects/ }).click();
  await page.getByRole("button", { name: /^Models/ }).click();
  await page.getByRole("button", { name: "Add model", exact: true }).click();
  await page
    .getByRole("textbox", { name: /Model name or Hugging Face link/ })
    .fill("https://example.com/untrusted");
  await page.getByRole("button", { name: "Search or inspect model" }).click();
  await expect(page.getByRole("alert")).toContainText("huggingface.co");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Add model", exact: true }),
  ).toBeFocused();
});

test("narrow layout fits and project dialog remains usable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: /^Projects/ }).click();
  await page
    .getByRole("button", { name: "New project", exact: true })
    .last()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByLabel("Project name").fill("Small screen");
  await page
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await expect(page.locator("#prompt")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../artifacts/mobile-tested.png",
    fullPage: true,
  });
});
