import { goTo } from "./nav-helpers";
import { chooseOption } from "./select-helper";
import { test, expect, venvPython } from "./fixtures";
import { execFileSync } from "node:child_process";
const headers = { "X-Servus-Client": "1" };

test("storage measures actual model files, exposes paths and filters", async ({
  page,
  context,
}) => {
  const system = await (await page.request.get("/api/system")).json();
  execFileSync(
    venvPython,
    [
      "-c",
      "import sys; from pathlib import Path; from servus.infrastructure.persistence.store import Store; from servus.core.config import Settings; s=Store(Settings(data_dir=Path(sys.argv[1]),projects_dir=Path(sys.argv[2]))); p=Path(sys.argv[1])/'storage-fixture'; p.mkdir(exist_ok=True); (p/'weights.safetensors').write_bytes(b'x'*2048); s.put('text_model',{'id':'storage-fixture','name':'Storage fixture','path':str(p),'family':'qwen3','license':'MIT','size_bytes':2048}); s.close()",
      system.data_dir,
      system.projects_dir,
    ],
    { windowsHide: true },
  );
  await page.goto("/");
  await goTo(page, "Performance");
  await page.getByRole("tab", { name: "Storage", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Measure again", exact: true }),
  ).toBeEnabled({ timeout: 15000 });
  await page
    .getByRole("button", { name: "Measure again", exact: true })
    .click();
  await page.getByLabel("Search storage").fill("Storage fixture");
  const row = page.getByRole("row").filter({ hasText: "Storage fixture" });
  await expect(row).toContainText("2.0 KB", { timeout: 15000 });
  await expect(row).toContainText("storage-fixture");
  await chooseOption(page.getByLabel("Storage category"), "Text models");
  await expect(row).toBeVisible();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await row
    .getByRole("button", { name: "Copy path for Storage fixture" })
    .click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "storage-fixture",
  );
  await page.getByRole("tab", { name: "Now", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "What you made" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("optional model size warnings persist on mobile", async ({ page }) => {
  await page.request.put("/api/insights/preferences", {
    headers,
    data: { warnings_enabled: false },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await goTo(page, "Performance");
  const warnings = page.getByRole("switch", {
    name: "Warn me when a model may be too big",
  });
  await expect(warnings).not.toBeChecked();
  await warnings.check();
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/api/insights/hardware")).json())
          .warnings_enabled,
    )
    .toBe(true);
  await page.reload();
  await expect(warnings).toBeChecked();
  await warnings.uncheck();
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/api/insights/hardware")).json())
          .warnings_enabled,
    )
    .toBe(false);
  await page.getByRole("tab", { name: "Speed test", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "PC benchmark", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await goTo(page, "Add-ons");
  await expect(
    page.getByRole("heading", { name: "Add-ons", exact: true }),
  ).toBeVisible();
});
