import { goTo } from "./nav-helpers";
import { test, expect } from "./fixtures";

test("project workspace files are understandable, persistent and usable on mobile", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await goTo(page, "Create");
  await page.getByRole("button", { name: /^New project/ }).click();
  await page.getByLabel("Project name").fill("Workspace UI validation");
  await page
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await page.getByRole("tab", { name: "Workspace", exact: true }).click();
  await page
    .getByRole("button", { name: "Create your first workspace" })
    .click();
  await page.getByLabel("Workspace name").fill("My Python workspace");
  await page
    .getByRole("button", { name: "Create workspace", exact: true })
    .click();
  await expect(page.getByLabel("Workspace filename")).toHaveValue("main.py");
  await expect(page.getByLabel("Workspace file contents")).toHaveValue(
    /Hello from your workspace/,
  );
  await expect(
    page.getByLabel("Allow the assistant to use this workspace"),
  ).not.toBeChecked();
  await page.getByRole("button", { name: "New file", exact: true }).click();
  await page.getByLabel("Workspace filename").fill("notes.json");
  await page.getByLabel("Workspace file contents").fill('{"saved": true}');
  await page.getByRole("button", { name: "Save file", exact: true }).click();
  await expect(page.locator(".workspace-notice")).toHaveText("File saved.");
  await page.getByRole("button", { name: "notes.json", exact: true }).click();
  await expect(page.getByLabel("Workspace file contents")).toHaveValue(
    '{"saved": true}',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("button", { name: "Export files", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../artifacts/workspace-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Environment", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Save environment", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("agents can be saved off, reviewed, and deleted with exact confirmation", async ({
  page,
}) => {
  await page.goto("/");
  await goTo(page, "Automations");
  await page.getByRole("button", { name: "Agents", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Automation agents" });
  await modal.getByRole("button", { name: "New agent" }).click();
  await modal.getByLabel("Name", { exact: true }).fill("Writing helper");
  await modal
    .getByLabel("Agent instructions", { exact: true })
    .fill("Summarize the input in plain language.");
  await expect(
    modal.getByLabel("Enable this agent for automation runs"),
  ).not.toBeChecked();
  await modal.getByRole("button", { name: "Save agent", exact: true }).click();
  await expect(
    modal.getByRole("status").filter({ hasText: "Agent saved" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await modal.evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../artifacts/agents-mobile.png",
    fullPage: true,
  });
  await modal.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(
    modal.getByRole("button", { name: "Delete permanently", exact: true }),
  ).toBeDisabled();
  await modal.getByLabel("Confirm agent name").fill("Writing helper");
  await modal
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(
    modal.getByText("A reusable assistant for an automation"),
  ).toBeVisible();
});
