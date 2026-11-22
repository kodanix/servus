import { test, expect } from "./fixtures";
import path from "node:path";
import { chooseOption } from "./select-helper";

test("portable workflow import maps a project, never auto-runs, then exports both formats", async ({
  page,
}) => {
  page.on("dialog", (dialog) => dialog.accept());
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const project = await (
    await page.request.post("/api/projects", {
      headers: { "X-Servus-Client": "1" },
      data: { name: "Package destination" },
    })
  ).json();
  await page.goto("/");
  await page.getByRole("button", { name: /^Automation/ }).click();
  await page.getByRole("button", { name: "Import workflow JSON" }).click();
  const dialog = page.getByRole("dialog", { name: "Import a workflow" });
  await dialog
    .getByLabel("Shared workflow file")
    .setInputFiles(
      path.resolve("../examples/workflows/prompt-template.servusflow.json"),
    );
  await expect(
    dialog.getByText("A first shared workflow", { exact: true }),
  ).toBeVisible();
  await chooseOption(
    dialog.getByRole("combobox", { name: "Workflow project binding" }),
    project.id,
  );
  await dialog.getByRole("button", { name: "Prepare and import" }).click();
  await expect(
    dialog.getByRole("button", { name: "Open imported workflow" }),
  ).toBeVisible();
  const runs = await (await page.request.get("/api/automations/runs")).json();
  expect(
    runs.filter((r: { name: string }) => r.name === "A first shared workflow"),
  ).toHaveLength(0);
  const original = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Download original package" })
    .click();
  expect((await original).suggestedFilename()).toBe("source.servusflow");
  await dialog.getByRole("button", { name: "Open imported workflow" }).click();
  await expect(page.getByLabel("Workflow name")).toHaveValue(
    "A first shared workflow",
  );
  await page.getByRole("button", { name: "Preview & run" }).click();
  await page.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(page.locator(".flow-current-run .run-status")).toHaveText(
    "completed",
  );
  await page.getByRole("button", { name: "Export workflow JSON" }).click();
  const sharing = page.getByRole("dialog", { name: "Share this workflow" });
  const json = page.waitForEvent("download");
  await sharing.getByRole("button", { name: /Workflow JSON A small/ }).click();
  expect((await json).suggestedFilename()).toBe("workflow.servusflow.json");
  const archive = page.waitForEvent("download");
  await sharing
    .getByRole("button", { name: /Workflow bundle The same/ })
    .click();
  expect((await archive).suggestedFilename()).toBe("workflow.servusflow");
  expect(errors).toEqual([]);
});

test("pending model setup remains readable and accessible on a narrow screen", async ({
  page,
}) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: /^Automation/ }).click();
  await page.getByRole("button", { name: "Import workflow JSON" }).click();
  const dialog = page.getByRole("dialog", { name: "Import a workflow" });
  await dialog
    .getByLabel("Shared workflow file")
    .setInputFiles(
      path.resolve("../examples/workflows/writer-agent.servusflow.json"),
    );
  await expect(
    dialog.getByText("Your writing model", { exact: true }),
  ).toBeVisible();
  await dialog.getByText("2 included definitions", { exact: true }).click();
  await dialog
    .getByText("Plain language · skill · imported inactive", { exact: true })
    .click();
  await expect(
    dialog.locator("pre").filter({ hasText: "Use short sentences" }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Import only", exact: true })
    .click();
  await expect(
    dialog.getByText(
      "Imported. Choose missing resources or prepare downloads before running.",
    ),
  ).toBeVisible();
  const width = await dialog.evaluate((el) => ({
    actual: el.scrollWidth,
    available: el.clientWidth,
  }));
  expect(width.actual).toBeLessThanOrEqual(width.available + 1);
  await page.screenshot({
    path: "../artifacts/workflow-import-mobile.png",
    fullPage: true,
  });
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Import workflow JSON" }).click();
  await expect(
    dialog.getByRole("heading", { name: "Recent imports" }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", {
      name: /An assistant for short drafts Continue setup/,
    }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Agents", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Agents");
});
