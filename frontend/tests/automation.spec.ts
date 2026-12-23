import { goTo } from "./nav-helpers";
import { chooseOption } from "./select-helper";
import { test, expect, venvPython } from "./fixtures";
import { execFileSync } from "node:child_process";

test("visual workflow connects, saves, previews, runs and exports", async ({
  page,
}) => {
  page.on("dialog", (dialog) => dialog.accept());
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await goTo(page, "Automations");
  await page.getByRole("button", { name: /^Organize my models/ }).click();
  await expect(page.locator(".flow-step")).toHaveCount(3);
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);
  await page.getByLabel("Automation name").fill("My organization workflow");
  await page
    .locator(".react-flow__node")
    .filter({ hasText: "Group models" })
    .click();
  await page.getByRole("button", { name: "Add step", exact: true }).click();
  await page
    .locator(".step-palette")
    .getByRole("button", { name: /Add to collection/ })
    .click();
  await expect(page.locator(".flow-step")).toHaveCount(4);
  await page.getByLabel("Collection name").fill("My collection");
  await expect(page.locator(".react-flow__edge")).toHaveCount(3);
  await page
    .locator(".react-flow__node")
    .filter({ hasText: "Group models" })
    .click();
  await page
    .getByRole("button", { name: "Disconnect Add to collection" })
    .click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);
  await page.getByRole("button", { name: "Connect step", exact: true }).click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(3);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".flow-title small")).toHaveText("Saved");
  const workflows = await (await page.request.get("/api/automations")).json();
  const saved = workflows.find(
    (w: { name: string }) => w.name === "My organization workflow",
  );
  expect(saved.dedicated_environment).toBe(true);
  const environment = await (
    await page.request.get(`/api/automations/${saved.id}/environment`)
  ).json();
  expect(environment.mode).toBe("dedicated");
  expect(environment.capabilities.network_in_container).toBe(false);
  const flowMenu = page.locator(".flow-bar").getByRole("button", {
    name: "More",
    exact: true,
  });
  await flowMenu.click();
  await page.getByRole("menuitem", { name: "Where it runs" }).click();
  await page.locator(".flow-environment summary").click();
  await expect(page.locator(".flow-environment")).toContainText(
    "Email connectors, desktop widgets and GPU video runtimes are not available yet",
  );
  await page.screenshot({
    path: "../artifacts/workflow-private-environment.png",
  });
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Ready to start?" });
  await expect(review).toBeVisible();
  await review.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.locator(".flow-current-run .run-status")).toHaveText(
    "Done",
  );
  await expect(page.locator(".flow-step.completed")).toHaveCount(4);
  await page.getByRole("button", { name: "Show results" }).click();
  await expect(page.locator(".run-details")).toContainText(
    "Automation completed",
  );
  await page.reload();
  await goTo(page, "Automations");
  await page.getByRole("button", { name: /^My organization workflow/ }).click();
  await expect(page.getByLabel("Automation name")).toHaveValue(
    "My organization workflow",
  );
  await expect(page.locator(".flow-step")).toHaveCount(4);
  const downloaded = page.waitForEvent("download");
  await flowMenu.click();
  await page.getByRole("menuitem", { name: "Save as a file" }).click();
  await page.getByText("Legacy format", { exact: true }).click();
  await page.getByRole("button", { name: "Download legacy JSON" }).click();
  expect((await downloaded).suggestedFilename()).toBe("servus-workflow.json");
  expect(errors).toEqual([]);
});

test("dragging an arrow connects handles and rejects incomplete graph", async ({
  page,
}) => {
  await page.goto("/");
  await goTo(page, "Automations");
  await page.getByRole("button", { name: /^Organize my models/ }).click();
  const node = page.locator('.react-flow__node[data-id="step2"]');
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);
  await node.click();
  await page.getByRole("button", { name: "Disconnect Group models" }).click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("disconnected");
  const source = await node.locator(".react-flow__handle-right").boundingBox();
  const target = await page
    .locator('.react-flow__node[data-id="step3"] .react-flow__handle-left')
    .boundingBox();
  await page.mouse.move(
    source!.x + source!.width / 2,
    source!.y + source!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    target!.x + target!.width / 2,
    target!.y + target!.height / 2,
    { steps: 20 },
  );
  await page.mouse.up();
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);
  // Moving a step persists its coordinates in the browser draft.
  const before = await node.boundingBox();
  await page.mouse.move(before!.x + 80, before!.y + 50);
  await page.mouse.down();
  await page.mouse.move(before!.x + 95, before!.y + 100, { steps: 10 });
  await page.mouse.up();
  const draft = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("servus.automation.draft")!),
  );
  expect(
    draft.nodes.find((n: { id: string }) => n.id === "step2").position.y,
  ).toBeGreaterThan(100);
});

test("custom labels and collections persist, and mobile layout fits", async ({
  page,
}) => {
  const system = await (await page.request.get("/api/system")).json();
  execFileSync(
    venvPython,
    [
      "-c",
      `
import sys
from pathlib import Path
from servus.core.config import Settings
from servus.infrastructure.persistence.store import Store
from servus.modules.models.labels import annotate
store = Store(Settings(data_dir=Path(sys.argv[1]), projects_dir=Path(sys.argv[2])))
folder = Path(sys.argv[1]) / 'group-test-model'
folder.mkdir(exist_ok=True)
store.put('model', annotate({'id':'groups-test','name':'Collection fixture','family':'sdxl','kind':'lora','format':'single','source':'local','path':str(folder),'license':'MIT','repo':None}))
store.close()
`,
      system.data_dir,
      system.projects_dir,
    ],
    { windowsHide: true },
  );
  await page.goto("/");
  await goTo(page, "Models");
  const modelOption = async (name: string) => {
    await page
      .getByRole("button", { name: "Options for Collection fixture" })
      .click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  await modelOption("Labels and collections");
  await page
    .getByLabel("Custom labels", { exact: true })
    .fill("photography, portraits");
  await page.getByLabel("Collections", { exact: true }).fill("My studio");
  await page.getByRole("button", { name: "Save organization" }).click();
  await expect(page.locator(".model-row")).toHaveCount(1);
  await expect(page.locator(".model-row")).toContainText("Collection fixture");
  await expect(page.locator(".model-label.custom")).toHaveCount(2);
  const refreshed = page.waitForResponse("**/api/models/groups-test/labels");
  await modelOption("Read labels again");
  expect((await refreshed).ok()).toBe(true);
  await page.reload();
  await goTo(page, "Models");
  await expect(page.locator(".model-label.custom")).toContainText([
    "photography",
    "portraits",
  ]);
  await modelOption("Labels and collections");
  await expect(page.getByLabel("Collections", { exact: true })).toHaveValue(
    "My studio",
  );
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await goTo(page, "Automations");
  await expect(
    page.getByRole("heading", { name: "Automations", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("region", { name: "New automation" })
    .getByRole("button", { name: /^Organize my models/ })
    .click();
  await expect(
    page.getByRole("button", { name: "Start", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await page.locator('.react-flow__node[data-id="step3"]').click();
  await page.getByLabel("Style", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".flow-title small")).toHaveText("Saved");
  const saved = await (await page.request.get("/api/automations")).json();
  expect(
    saved.some(
      (w: { nodes: { kind: string; config: { dimensions: string[] } }[] }) =>
        w.nodes.some(
          (n) => n.kind === "groups" && !n.config.dimensions.includes("style"),
        ),
    ),
  ).toBe(true);
});

test("prompt template validates choices and imports exported workflows", async ({
  page,
}) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/");
  await goTo(page, "Automations");
  await page.getByRole("button", { name: /^Many pictures at once/ }).click();
  await page.locator('.react-flow__node[data-id="step1"]').click();
  await page
    .getByLabel("Prompts", { exact: true })
    .fill("A tiny orange boat\nA blue mountain");
  await page.locator('.react-flow__node[data-id="step2"]').click();
  await chooseOption(page.getByLabel("Save in project"), "");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("choose a project");
  const imported = {
    name: "Imported workflow",
    schema_version: 1,
    nodes: [
      { id: "library", kind: "models", position: { x: 0, y: 0 }, config: {} },
      { id: "labels", kind: "labels", position: { x: 300, y: 0 }, config: {} },
    ],
    edges: [{ id: "arrow", source: "library", target: "labels" }],
  };
  await page.getByLabel("Automation file").setInputFiles({
    name: "workflow.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(imported)),
  });
  await expect(page.getByLabel("Automation name")).toHaveValue(
    "Imported workflow",
  );
  await expect(page.locator(".flow-step")).toHaveCount(2);
  const saved = await (await page.request.get("/api/automations")).json();
  expect(
    saved.some((w: { name: string }) => w.name === "Imported workflow"),
  ).toBe(true);
});

test("unsaved work stays reachable and is not replaced without a question", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/");
  await goTo(page, "Automations");
  await page.getByRole("button", { name: /^Write and save/ }).click();
  await page.getByLabel("Automation name").fill("My half-finished plan");
  await page.getByRole("button", { name: "All automations" }).click();
  const draft = page.getByRole("button", {
    name: /^My half-finished plan/,
  });
  await expect(draft).toBeVisible();
  await page.reload();
  await goTo(page, "Automations");
  await page.getByRole("button", { name: /^Start empty/ }).click();
  const question = page.getByRole("dialog", {
    name: "Throw away your changes?",
  });
  await expect(question).toContainText("My half-finished plan");
  await question.getByRole("button", { name: "Cancel" }).click();
  await draft.click();
  await expect(page.getByLabel("Automation name")).toHaveValue(
    "My half-finished plan",
  );
  // Throwing it away on purpose leaves nothing behind.
  await page.getByRole("button", { name: "All automations" }).click();
  await page.getByRole("button", { name: /^Throw away/ }).click();
  await expect(draft).toHaveCount(0);
});
