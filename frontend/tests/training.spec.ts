import { goTo } from "./nav-helpers";
import { chooseOption } from "./select-helper";
import { test, expect, venvPython } from "./fixtures";
import { execFileSync } from "node:child_process";
import path from "node:path";

const headers = { "X-Servus-Client": "1" };
const base = {
  id: "training-base",
  name: "Training base",
  family: "sdxl",
  kind: "model",
  source: "local",
  license: "mit",
  labels: [],
};

test("import a dataset, review captions, start and stop a training run", async ({
  page,
}) => {
  const project = await (
    await page.request.post("/api/projects", {
      headers,
      data: { name: "Browser training" },
    })
  ).json();
  const system = await (await page.request.get("/api/system")).json();
  const source = path.join(system.data_dir, "browser-training-images");
  execFileSync(
    venvPython,
    [
      "-c",
      `
import sys
from pathlib import Path
from PIL import Image
folder=Path(sys.argv[1]);folder.mkdir(exist_ok=True)
Image.new('RGB',(96,96),'orange').save(folder/'one.png')
Image.new('RGB',(96,96),'navy').save(folder/'two.png')
(folder/'one.txt').write_text('a source caption')
`,
      source,
    ],
    { windowsHide: true },
  );
  let run: any = null;
  let submitted: any = null;
  await page.route("**/api/models", (route) => route.fulfill({ json: [base] }));
  await page.route("**/api/training/capabilities", (route) =>
    route.fulfill({ json: { ready: true, device: "Test GPU", vram_gb: 16 } }),
  );
  await page.route("**/api/training/runs", async (route) => {
    if (route.request().method() === "POST") {
      submitted = route.request().postDataJSON();
      run = {
        id: "ui-training",
        name: submitted.name,
        project_id: project.id,
        model_id: base.id,
        model_name: base.name,
        dataset_name: "Caption practice",
        image_count: 2,
        config: submitted,
        status: "running",
        phase: "training",
        step: 1,
        loss: 0.4,
        history: [{ step: 1, loss: 0.4 }],
        message: "Step 1 of 100",
        created_at: new Date().toISOString(),
        folder: "test fixture",
      };
      await route.fulfill({ status: 202, json: run });
    } else await route.fulfill({ json: run ? [run] : [] });
  });
  await page.route("**/api/training/runs/ui-training/cancel", async (route) => {
    run = {
      ...run,
      status: "cancelled",
      message: "Stopped. Saved weight snapshots are kept in the run folder.",
    };
    await route.fulfill({ json: { status: "cancelled" } });
  });
  await page.goto("/");
  await goTo(page, "Train");
  await page.getByText("More options", { exact: true }).click();
  await chooseOption(
    page.getByRole("combobox", { name: "Save results in", exact: true }),
    project.id,
  );
  await page
    .getByLabel("Name of what it learns", { exact: true })
    .fill("Orange studies");
  await page.getByRole("button", { name: /^A little/ }).click();
  await page
    .getByRole("button", { name: /Choose a folder with pictures/ })
    .click();
  await page
    .getByLabel("Name of this set", { exact: true })
    .fill("Caption practice");
  await page
    .getByRole("textbox", { name: /Folder with the pictures/ })
    .fill(source);
  await page.getByRole("button", { name: "Add pictures", exact: true }).click();
  await expect(
    page.getByText("1 pictures need a description", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Start teaching", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Describe the pictures", exact: true })
    .click();
  await expect(
    page.getByLabel("Caption for one.png", { exact: true }),
  ).toHaveValue("a source caption");
  await page
    .getByLabel("Caption for missing images", { exact: true })
    .fill("a painting in srvorange style");
  await page.getByRole("button", { name: /Fill 1 empty/ }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("All pictures have a description", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Start teaching", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Orange studies", exact: true }),
  ).toBeVisible();
  expect(submitted).toMatchObject({
    model_id: base.id,
    project_id: project.id,
    steps: 100,
    rank: 4,
  });
  const datasets = await (
    await page.request.get(`/api/training/datasets?project_id=${project.id}`)
  ).json();
  expect(datasets[0].items[1].caption).toBe("a painting in srvorange style");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.locator(".run-status")).toHaveText("Stopped");
  await page.reload();
  await goTo(page, "Train");
  await expect(
    page.getByLabel("Name of what it learns", { exact: true }),
  ).toHaveValue("Orange studies");
});

test("completed training is inspectable on mobile and applies its LoRA", async ({
  page,
}) => {
  const project = await (
    await page.request.post("/api/projects", {
      headers,
      data: { name: "Ready to create" },
    })
  ).json();
  const lora = {
    id: "trained-lora",
    name: "My learned style",
    family: "sdxl",
    kind: "lora",
    base_model_id: base.id,
    source: "training",
    license: "mit",
    labels: [],
  };
  const run = {
    id: "finished",
    name: "My learned style",
    project_id: project.id,
    model_id: base.id,
    model_name: base.name,
    dataset_name: "Illustrations",
    image_count: 20,
    status: "completed",
    phase: "completed",
    step: 100,
    loss: 0.2,
    message: "LoRA saved to your model library",
    trained_model_id: lora.id,
    checkpoint_path: "fixture.safetensors",
    checkpoint_step: 100,
    elapsed_seconds: 150,
    created_at: new Date().toISOString(),
    folder: "fixture",
    config: {
      name: "My learned style",
      project_id: project.id,
      model_id: base.id,
      dataset_id: "dataset",
      steps: 100,
      rank: 4,
      resolution: 512,
      learning_rate: 0.0001,
      gradient_accumulation: 1,
      seed: 42,
      save_every: 100,
    },
    history: [
      { step: 1, loss: 0.6 },
      { step: 50, loss: 0.3 },
      { step: 100, loss: 0.2 },
    ],
  };
  await page.route("**/api/models", (route) =>
    route.fulfill({ json: [base, lora] }),
  );
  await page.route("**/api/training/runs", (route) =>
    route.fulfill({ json: [run] }),
  );
  await page.route("**/api/training/capabilities", (route) =>
    route.fulfill({ json: { ready: true, device: "Test GPU", vram_gb: 16 } }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await goTo(page, "Train");
  await page.getByRole("tab", { name: /^Results/ }).click();
  await page.getByText("Technical details", { exact: true }).click();
  await expect(
    page.getByRole("img", { name: /Training loss from/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Make pictures with it", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Ready to create", exact: true }),
  ).toBeVisible();
  await expect(page.locator("#model")).toHaveText(base.name);
  await page.getByText("More options", { exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Style add-on", exact: true }),
  ).toHaveText(lora.name);
});
