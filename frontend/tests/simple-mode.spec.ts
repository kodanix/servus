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

test("the Models page offers tested chat models rated for this computer", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: "Models", exact: true })
    .click();
  await expect(
    page.getByRole("tab", { name: "Chat models", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("tab", { name: "Database", exact: true }),
  ).toHaveCount(0);
  const gallery = page.getByRole("list", { name: "Models you can download" });
  for (const name of [
    "Qwen3 0.6B",
    "Qwen3 1.7B",
    "Granite 4.0 Micro",
    "Qwen3 4B",
    "Qwen3 8B",
    "Phi-4",
  ])
    await expect(
      gallery.getByRole("button", { name: `Download ${name}`, exact: true }),
    ).toBeVisible();
  await expect(gallery.getByText("Best for your computer")).toHaveCount(1);
  await expect(gallery.getByText("free to use").first()).toBeVisible();

  await page.getByRole("tab", { name: "Image models", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Add model", exact: true }),
  ).toBeVisible();
});

test("one click downloads a chat model and shows its progress", async ({
  page,
}) => {
  let requested: { source?: string; filename?: string } = {};
  let started = false;
  const job = {
    id: "download-1",
    kind: "text-download",
    title: "Importing text model",
    status: "running",
    progress: 42,
    message: "Downloading 1/1",
    created_at: new Date().toISOString(),
    payload: { request: { filename: "Qwen3-0.6B-Q8_0.gguf" } },
  };
  await page.route("**/api/text/models/hub", async (route) => {
    requested = route.request().postDataJSON();
    started = true;
    await route.fulfill({ status: 202, json: job });
  });
  await page.route("**/api/jobs", (route) =>
    route.fulfill({ json: started ? [job] : [] }),
  );
  await page.addInitScript(() => localStorage.setItem("servus.page", "models"));
  await page.goto("/");
  await page
    .getByRole("button", { name: "Download Qwen3 0.6B", exact: true })
    .click();
  const progress = page.getByRole("progressbar", {
    name: "Downloading Qwen3 0.6B",
  });
  await expect(progress).toContainText("Downloading… 42%");
  expect(requested.filename).toBe("Qwen3-0.6B-Q8_0.gguf");
  expect(requested.source).toMatch(
    /^https:\/\/huggingface\.co\/Qwen\/Qwen3-0\.6B-GGUF\/tree\/[0-9a-f]{40}$/,
  );
});
