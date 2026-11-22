import { test, expect } from "./fixtures";
import { chooseOption } from "./select-helper";

test("saved manual task context is accessible, editable and preserves copied settings without inference", async ({
  page,
}) => {
  const headers = { "X-Servus-Client": "1" };
  const project = await (
    await page.request.post("/api/projects", {
      headers,
      data: { name: "Task context fixture", template_id: "custom" },
    })
  ).json();
  const created = await page.request.post("/api/tasks", {
    headers,
    data: {
      name: "Saved manual context",
      project_id: project.id,
      kind: "writing",
      model_id: "task-context-fixture",
      input_text: "A saved writing request",
      settings: {
        context_mode: "manual",
        context_window: 12288,
        context_target: 65536,
        context_limit: 32768,
        memory_reserve_mb: 2048,
        auto_compact: false,
        max_tokens: 1024,
        temperature: 0.8,
      },
    },
  });
  expect(created.ok()).toBeTruthy();
  const saved = await created.json();
  let inferenceRequests = 0;
  await page.route("**/api/tasks/*/run", (route) => {
    inferenceRequests++;
    return route.fulfill({
      status: 500,
      json: { detail: "No inference is expected in this settings check" },
    });
  });
  await page.route("**/api/text/models", (route) =>
    route.fulfill({
      json: [{ id: "task-context-fixture", name: "Fixture model" }],
    }),
  );
  await page.route("**/api/connections/mcp-tools?*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/text/context/preview", (route) =>
    route.fulfill({
      json: {
        context_window: route.request().postDataJSON().context_window,
        model_limit: 65536,
        status: "estimated",
        method: "fixture",
      },
    }),
  );
  await page.addInitScript(
    ({ taskId, projectId }) => {
      localStorage.setItem("servus.page", "tasks");
      localStorage.setItem("servus.project", projectId);
      localStorage.setItem("servus.open.task", taskId);
    },
    { taskId: saved.id, projectId: project.id },
  );
  await page.goto("/");
  await expect(page.getByLabel("Task name", { exact: true })).toHaveValue(
    "Saved manual context",
  );
  await page
    .locator("summary")
    .filter({ hasText: "Schedule and options" })
    .click();
  await page.locator("summary").filter({ hasText: "Model context" }).click();
  await expect(page.getByLabel("Manual context capacity")).toHaveValue("12288");
  await expect(
    page.getByText("Automatically compact this chat", { exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Manual context capacity").fill("24576");
  await page
    .locator("summary")
    .filter({ hasText: "Context limits & memory reserve" })
    .click();
  await expect(page.getByLabel("Memory reserve", { exact: true })).toHaveValue(
    "2048",
  );
  await page.getByRole("button", { name: "Save task", exact: true }).click();
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/tasks/${saved.id}`)).json())
          .settings.context_window,
    )
    .toBe(24576);
  const updated = await (
    await page.request.get(`/api/tasks/${saved.id}`)
  ).json();
  expect(updated.settings).toMatchObject({
    ...saved.settings,
    context_window: 24576,
  });
  await chooseOption(
    page.getByLabel("Context sizing", { exact: true }),
    "auto",
  );
  await page.getByRole("button", { name: "Save task", exact: true }).click();
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/tasks/${saved.id}`)).json())
          .settings.context_mode,
    )
    .toBe("auto");
  await page.reload();
  await expect(page.getByLabel("Task name", { exact: true })).toHaveValue(
    "Saved manual context",
  );
  await page
    .locator("summary")
    .filter({ hasText: "Schedule and options" })
    .click();
  await page.locator("summary").filter({ hasText: "Model context" }).click();
  await expect(
    page.getByLabel("Automatic priority", { exact: true }),
  ).toBeVisible();
  expect(inferenceRequests).toBe(0);
});
