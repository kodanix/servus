import { chatResponse } from "./chat-helpers";
import { openChatSettings } from "./chat-helpers";
import { test, expect, venvPython } from "./fixtures";
import { execFileSync } from "node:child_process";

const headers = { "X-Servus-Client": "1" };
test.beforeEach(async ({ page }) => {
  const system = await (await page.request.get("/api/system")).json();
  execFileSync(
    venvPython,
    [
      "-c",
      `
import sys
from pathlib import Path
from servus.infrastructure.persistence.store import Store
from servus.core.config import Settings
s=Store(Settings(data_dir=Path(sys.argv[1]),projects_dir=Path(sys.argv[2])))
s.put('text_model',{'id':'assistant-fixture','name':'Qwen3 assistant fixture','repo':'Qwen/Qwen3-4B','path':'fixture','family':'qwen3','size_bytes':8000000,'license':'apache-2.0','source':'local'})
s.close()
`,
      system.data_dir,
      system.projects_dir,
    ],
    { windowsHide: true },
  );
  await page.request.put("/api/assistant/mcp", {
    headers,
    data: { enabled: false },
  });
});

test("assistant is on in a new chat, can be switched off, and remains per conversation", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const toggle = page.getByRole("switch", {
    name: "Assistant mode",
    exact: true,
  });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(
    page.getByText("Assistant can search the web and use the app", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByPlaceholder("Ask Servus to help or take an action…"),
  ).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.getByText("Chat only", { exact: true })).toBeVisible();
  await expect(
    page.getByPlaceholder("Message your model (chat only)…"),
  ).toBeVisible();
  const id = await page.evaluate(() => localStorage.getItem("servus.chat"));
  const chat = await (await page.request.get(`/api/text/chats/${id}`)).json();
  expect(chat.assistant_enabled).toBe(false);
  expect(chat.model_id).toBe("assistant-fixture");
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await page.setViewportSize({ width: 390, height: 844 });
  await openChatSettings(page, "Tools & workspace");
  await expect(
    page.getByRole("button", { name: "Tools & connections", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("completed tool actions are inspectable and open their saved visual flow", async ({
  page,
}) => {
  const workflow = await (
    await page.request.post("/api/automations", {
      headers,
      data: {
        name: "Assistant saved flow",
        schema_version: 1,
        nodes: [
          {
            id: "models",
            kind: "models",
            position: { x: 50, y: 100 },
            config: { ids: [] },
          },
        ],
        edges: [],
      },
    })
  ).json();
  const created = await (
    await page.request.post("/api/text/chats", {
      headers,
      data: {
        title: "Tool history fixture",
        model_id: "assistant-fixture",
        assistant_enabled: true,
      },
    })
  ).json();
  const chat = {
    ...created,
    messages: [
      {
        id: "request",
        role: "user",
        content: "Create a flow",
        status: "completed",
        created_at: new Date().toISOString(),
      },
      {
        id: "answer",
        role: "assistant",
        content: "Saved your visual flow.",
        model_name: "Qwen3 assistant fixture",
        status: "completed",
        assistant_mode: true,
        created_at: new Date().toISOString(),
        actions: [
          {
            id: "action",
            tool: "create_image_workflow",
            arguments: { name: workflow.name },
            status: "completed",
            result: { workflow },
          },
        ],
      },
    ],
  };
  await page.route(`**/api/text/chats/${created.id}{,/updates*}`, (route) =>
    route.fulfill({ json: chatResponse(route.request().url(), chat) }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await page
    .locator(".chat-list-item")
    .filter({ hasText: "Tool history fixture" })
    .click();
  await expect(
    page.getByText("Saved your visual flow.", { exact: true }),
  ).toBeVisible();
  await page.locator(".assistant-action summary").click();
  await expect(page.locator(".action-data")).toContainText(
    "Assistant saved flow",
  );
  await page
    .getByRole("button", { name: "Open saved flow", exact: true })
    .click();
  await expect(page.getByLabel("Workflow name", { exact: true })).toHaveValue(
    "Assistant saved flow",
  );
  await expect(page.locator(".react-flow__node")).toHaveCount(1);
});

test("MCP access requires opt-in token and deletion waits for human confirmation", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await openChatSettings(page, "Tools & workspace");
  await page
    .getByRole("button", { name: "Tools & connections", exact: true })
    .click();
  const enabled = page.getByRole("switch", {
    name: "Enable MCP server",
    exact: true,
  });
  await expect(enabled).toHaveAttribute("aria-checked", "false");
  await page
    .getByRole("button", { name: /^(Create|Replace) access token$/ })
    .click();
  const token = await page
    .getByLabel("MCP access token", { exact: true })
    .inputValue();
  expect(token.length).toBeGreaterThan(30);
  await expect(
    page.getByLabel("MCP access token", { exact: true }),
  ).toHaveAttribute("type", "password");
  await enabled.click();
  await expect(enabled).toHaveAttribute("aria-checked", "true");
  const project = await (
    await page.request.post("/api/projects", {
      headers,
      data: { name: "MCP deletion fixture" },
    })
  ).json();
  const response = await page.request.post("/mcp/", {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
    },
    data: {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "request_project_deletion",
        arguments: { project_id: project.id },
      },
    },
  });
  expect(response.ok()).toBe(true);
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await openChatSettings(page, "Tools & workspace");
  await page
    .getByRole("button", { name: "Tools & connections", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Review deletion", exact: true })
    .click();
  const confirm = page.getByRole("dialog", {
    name: "Confirm permanent deletion",
    exact: true,
  });
  await expect(
    confirm.getByRole("button", { name: "Delete permanently", exact: true }),
  ).toBeDisabled();
  const before = await (await page.request.get("/api/projects")).json();
  expect(before.some((p: { id: string }) => p.id === project.id)).toBe(true);
  await page
    .getByLabel("Confirm project deletion", { exact: true })
    .fill(project.name);
  await confirm
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(confirm).toHaveCount(0);
  await expect(
    page.getByText("Project deleted. Shared models were kept.", {
      exact: true,
    }),
  ).toBeVisible();
  await enabled.click();
  await expect(enabled).toHaveAttribute("aria-checked", "false");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() =>
      Object.values(localStorage).some((value) =>
        String(value).includes("Bearer "),
      ),
    ),
  ).toBe(false);
});

test("a folder on this computer is used only after the person allows it", async ({
  page,
}) => {
  let pending = true;
  let answer: unknown = null;
  await page.route("**/api/folders/requests?*", (route) =>
    route.fulfill({
      json: pending
        ? [
            {
              id: "r1",
              path: "C:\\Users\\Ana\\Documents\\Trip",
              reason: "Zip my trip photos",
            },
          ]
        : [],
    }),
  );
  await page.route("**/api/folders/requests/r1", async (route) => {
    answer = route.request().postDataJSON();
    pending = false;
    await route.fulfill({ json: { status: "denied", folder: null } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const question = page.getByRole("group", { name: "Folder permission" });
  // Chat-only conversations never show the question.
  const toggle = page.getByRole("switch", {
    name: "Assistant mode",
    exact: true,
  });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(question).toHaveCount(0);
  await toggle.click();
  await expect(question).toContainText("Let the assistant use this folder?");
  await expect(question).toContainText("C:\\Users\\Ana\\Documents\\Trip");
  await expect(question).toContainText("Zip my trip photos");
  await expect(question).toContainText("cannot delete or overwrite");
  await expect(
    question.getByRole("button", { name: "Allow and continue", exact: true }),
  ).toBeVisible();
  await question
    .getByRole("button", { name: "Don't allow", exact: true })
    .click();
  expect(answer).toEqual({ allow: false });
  await expect(question).toHaveCount(0);

  const dialog = await openChatSettings(page, "Tools & workspace");
  await expect(
    dialog.getByRole("region", { name: "Folders on this computer" }),
  ).toContainText("cannot delete or overwrite");
});
