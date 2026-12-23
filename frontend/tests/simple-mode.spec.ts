import { goTo } from "./nav-helpers";
import { test, expect } from "./fixtures";

// A fresh workspace shows the everyday pages; the rarer ones wait behind "More",
// and tools for experts are one setting away.
test.use({ storageState: { cookies: [], origins: [] } });

test("new people see a simple menu and can turn on expert options", async ({
  page,
}) => {
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Main navigation" });
  for (const name of ["Chat", "Create", "Files", "Models"])
    await expect(menu.getByRole("button", { name, exact: true })).toBeVisible();
  const rarer = ["Tasks", "Automations", "Train", "Add-ons", "Performance"];
  for (const name of rarer)
    await expect(menu.getByRole("button", { name, exact: true })).toHaveCount(
      0,
    );
  await menu.getByRole("button", { name: "More", exact: true }).click();
  for (const name of rarer)
    await expect(menu.getByRole("button", { name, exact: true })).toBeVisible();

  await goTo(page, "Automations");
  await expect(
    page.getByRole("button", { name: /^Write and save/ }),
  ).toBeVisible();
  const agents = page.getByRole("button", { name: "Agents", exact: true });
  await expect(agents).toHaveCount(0);

  await page.getByRole("button", { name: "App settings", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Settings", exact: true })
    .getByRole("switch", { name: "Show expert options" })
    .check();
  await page.keyboard.press("Escape");
  await expect(agents).toBeVisible();

  await page.reload();
  await expect(agents).toBeVisible();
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
    page.getByText(/Servus needs an AI model, about [\d.,]+ GB/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "I already have a model", exact: true }),
  ).toBeVisible();
});

test("the Models page offers tested chat models rated for this computer", async ({
  page,
}) => {
  await page.goto("/");
  await goTo(page, "Models");
  await expect(
    page.getByRole("tab", { name: "Chat", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  // Everybody can look for more, without the filters and numbers for experts.
  await page.getByRole("tab", { name: "Find more", exact: true }).click();
  await expect(page.getByLabel("Search model database")).toBeVisible();
  await expect(page.getByText("Refresh settings")).toHaveCount(0);
  await expect(page.locator(".catalog-advanced")).toHaveCount(0);
  await page.getByRole("tab", { name: "Chat", exact: true }).click();
  const gallery = page.getByRole("list", { name: "Models you can download" });
  for (const name of [
    "Qwen3 0.6B Unfiltered",
    "Qwen3 1.7B Unfiltered",
    "Qwen3 4B Unfiltered",
    "Qwen3 8B Unfiltered",
    "Qwen3 14B Unfiltered",
  ])
    await expect(
      gallery.getByRole("button", { name: `Download ${name}`, exact: true }),
    ).toBeVisible();
  await expect(gallery.getByText("Best for your computer")).toHaveCount(1);
  // Only models without a content filter are offered.
  await expect(gallery.getByRole("listitem")).toHaveCount(5);
  await expect(gallery.getByText("No content filter")).toHaveCount(5);

  await page.getByRole("tab", { name: "Pictures", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "Recommended picture models" })
      .getByRole("button", { name: "Use my own model", exact: true }),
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
    payload: {
      request: { filename: "mlabonne_Qwen3-0.6B-abliterated-Q8_0.gguf" },
    },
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
    .getByRole("button", {
      name: "Download Qwen3 0.6B Unfiltered",
      exact: true,
    })
    .click();
  const progress = page.getByRole("progressbar", {
    name: "Downloading Qwen3 0.6B Unfiltered",
  });
  await expect(progress).toContainText("Downloading… 42%");
  expect(requested.filename).toBe("mlabonne_Qwen3-0.6B-abliterated-Q8_0.gguf");
  expect(requested.source).toMatch(
    /^https:\/\/huggingface\.co\/bartowski\/mlabonne_Qwen3-0\.6B-abliterated-GGUF\/tree\/[0-9a-f]{40}$/,
  );
});

test("a downloaded chat model can be removed and offered again", async ({
  page,
}) => {
  const model = {
    id: "model-1",
    name: "mlabonne_Qwen3-0.6B-abliterated-Q8_0",
    path: "/data/text-models/bartowski--mlabonne_Qwen3-0.6B-abliterated-GGUF--685569d296a7/mlabonne_Qwen3-0.6B-abliterated-Q8_0.gguf",
    size_bytes: 639446688,
    format: "GGUF",
    backend: "llama.cpp",
    license: "Apache-2.0",
    repo: "bartowski/mlabonne_Qwen3-0.6B-abliterated-GGUF",
  };
  let installed = true;
  let deleted = "";
  await page.route("**/api/text/models", (route) =>
    route.fulfill({ json: installed ? [model] : [] }),
  );
  await page.route("**/api/text/models/recommended", async (route) => {
    const items = await (await route.fetch()).json();
    await route.fulfill({
      json: items.map((item: { key: string }) =>
        item.key === "qwen3-0.6b-unfiltered" && installed
          ? { ...item, installed_id: model.id }
          : item,
      ),
    });
  });
  const plan = {
    id: model.id,
    name: model.name,
    deletes_files: true,
    freed_bytes: model.size_bytes,
    kept_path: null,
    loaded: false,
    chats: 2,
    profiles: 0,
    other_uses: 0,
    replacement: null,
  };
  await page.route("**/api/text/models/model-1/removal", (route) =>
    route.fulfill({ json: plan }),
  );
  await page.route("**/api/text/models/model-1", async (route) => {
    deleted = route.request().method();
    installed = false;
    await route.fulfill({ json: { ...plan, removed: true } });
  });
  await page.addInitScript(() => {
    localStorage.setItem("servus.page", "models");
    localStorage.setItem("servus.text.model", "model-1");
  });
  await page.goto("/");

  const gallery = page.getByRole("list", { name: "Models you can download" });
  await expect(
    gallery.getByRole("button", {
      name: "Download Qwen3 1.7B Unfiltered",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    gallery.getByRole("button", {
      name: "Download Qwen3 0.6B Unfiltered",
      exact: true,
    }),
  ).toHaveCount(0);
  // A model without a content filter always says so.
  const unfiltered = gallery
    .getByRole("listitem")
    .filter({ hasText: "Qwen3 4B Unfiltered" });
  await expect(unfiltered).toContainText("No content filter");
  await expect(
    gallery.getByRole("listitem").filter({ hasText: "Best for your computer" }),
  ).toContainText("No content filter");

  const options = page.getByRole("button", {
    name: "Options for Qwen3 0.6B Unfiltered",
    exact: true,
  });
  await options.click();
  await page.getByRole("menuitem", { name: "Remove", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "Remove Qwen3 0.6B Unfiltered?",
  });
  await expect(dialog).toContainText("frees 609.82 MB of disk space");
  await expect(dialog).toContainText(
    "Chats that used this model (2) can continue after you add another model.",
  );

  // Changing your mind removes nothing.
  await dialog.getByRole("button", { name: "Keep model", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(deleted).toBe("");

  await options.click();
  await page.getByRole("menuitem", { name: "Remove", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Remove model", exact: true })
    .click();
  await expect(page.getByRole("main").getByRole("status")).toContainText(
    "Qwen3 0.6B Unfiltered was removed. 609.82 MB of disk space is free again.",
  );
  expect(deleted).toBe("DELETE");
  await expect(options).toHaveCount(0);
  await expect(
    gallery.getByRole("button", {
      name: "Download Qwen3 0.6B Unfiltered",
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("servus.text.model")),
  ).toBeNull();
});
