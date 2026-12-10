import { test, expect } from "./fixtures";

// A fresh workspace shows only the everyday pages; advanced pages are one setting away.
test.use({ storageState: { cookies: [], origins: [] } });

test("new people see a simple menu and can turn on advanced features", async ({
  page,
}) => {
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Main navigation" });
  for (const name of ["Chat", "Projects", "Tasks", "Models"])
    await expect(menu.getByRole("button", { name, exact: true })).toBeVisible();
  for (const name of ["Train", "Automation", "Extensions"])
    await expect(menu.getByRole("button", { name, exact: true })).toHaveCount(
      0,
    );

  await page.getByRole("button", { name: "App settings", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Settings", exact: true })
    .getByRole("checkbox", { name: /Show advanced features/ })
    .check();
  await page.keyboard.press("Escape");
  for (const name of ["Train", "Automation", "Extensions"])
    await expect(menu.getByRole("button", { name, exact: true })).toBeVisible();

  await page.reload();
  await expect(
    menu.getByRole("button", { name: "Automation", exact: true }),
  ).toBeVisible();
});

test("an empty workspace offers one clear way to get a model", async ({
  page,
}) => {
  await page.route("**/api/text/models", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.addInitScript(() => localStorage.setItem("servus.page", "text"));
  await page.goto("/");
  await expect(
    page.getByRole("button", {
      name: "Download the recommended model",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText(/Picked for your computer · about/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "I already have a model", exact: true }),
  ).toBeVisible();
});
