import { chooseOption } from "./select-helper";
import { test, expect } from "./fixtures";
import { execFileSync } from "node:child_process";
import path from "node:path";
const headers = { "X-Servus-Client": "1" };

test("storage measures actual model files, exposes paths, filters and exports", async ({
  page,
  context,
}) => {
  const system = await (await page.request.get("/api/system")).json();
  execFileSync(
    path.resolve("../.venv/Scripts/python.exe"),
    [
      "-c",
      "import sys; from pathlib import Path; from servus.infrastructure.persistence.store import Store; from servus.core.config import Settings; s=Store(Settings(data_dir=Path(sys.argv[1]),projects_dir=Path(sys.argv[2]))); p=Path(sys.argv[1])/'storage-fixture'; p.mkdir(exist_ok=True); (p/'weights.safetensors').write_bytes(b'x'*2048); s.put('text_model',{'id':'storage-fixture','name':'Storage fixture','path':str(p),'family':'qwen3','license':'MIT','size_bytes':2048}); s.close()",
      system.data_dir,
      system.projects_dir,
    ],
    { windowsHide: true },
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Insights", exact: true }).click();
  await page.getByRole("tab", { name: "Storage", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Scan storage", exact: true }),
  ).toBeEnabled({ timeout: 15000 });
  await page.getByRole("button", { name: "Scan storage", exact: true }).click();
  await page.getByLabel("Search storage").fill("Storage fixture");
  const row = page.getByRole("row").filter({ hasText: "Storage fixture" });
  await expect(row).toContainText("2.0 KiB", { timeout: 15000 });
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
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export report", exact: true })
    .click();
  expect((await download).suggestedFilename()).toBe("servus-insights.json");
  await page.getByRole("tab", { name: "Overview", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Generated image dimensions" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("hardware advice and optional warnings persist on mobile", async ({
  page,
}) => {
  await page.request.put("/api/insights/preferences", {
    headers,
    data: { warnings_enabled: false },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Insights", exact: true }).click();
  await page.getByRole("tab", { name: "Hardware", exact: true }).click();
  const warnings = page.getByLabel("Hardware warnings");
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
  await page.getByRole("tab", { name: "Hardware", exact: true }).click();
  await expect(warnings).toBeChecked();
  await expect(
    page.getByRole("heading", { name: "PC benchmark", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open Chat setup" }),
  ).toBeVisible();
  await warnings.uncheck();
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/api/insights/hardware")).json())
          .warnings_enabled,
    )
    .toBe(false);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Extensions", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Extensions", exact: true }),
  ).toBeVisible();
});
