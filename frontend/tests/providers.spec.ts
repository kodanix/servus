import { goTo } from "./nav-helpers";
import { openChatSettings } from "./chat-helpers";
import { expect, test } from "./fixtures";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chooseOption } from "./select-helper";

let server: Server;
let endpoint: string;
let generations = 0;
const headers = { "X-Servus-Client": "1" };
const fixtureKey = "servus-test-key-not-a-real-credential";

test.beforeAll(async () => {
  server = createServer((request, response) => {
    if (request.headers.authorization !== `Bearer ${fixtureKey}`) {
      response.writeHead(401).end();
      return;
    }
    if (request.url === "/v1/models") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ data: [{ id: "test-chat" }] }));
      return;
    }
    if (request.url !== "/v1/chat/completions") {
      response.writeHead(404).end();
      return;
    }
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
    });
    request.on("end", () => {
      generations++;
      const input = JSON.parse(body);
      response.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      });
      const emit = (value: unknown) =>
        response.write(
          `data: ${typeof value === "string" ? value : JSON.stringify(value)}\n\n`,
        );
      emit({
        choices: [{ delta: { content: "Hello from the test provider" } }],
      });
      if (input.messages.at(-1).content === "slow reply") {
        const timer = setInterval(
          () => emit({ choices: [{ delta: { content: "." } }] }),
          100,
        );
        response.on("close", () => clearInterval(timer));
      } else {
        emit({
          choices: [{ delta: {} }],
          usage: { prompt_tokens: 12, completion_tokens: 6 },
        });
        emit("[DONE]");
        response.end();
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test("chat workspace access is explicit, persists and can be cleared", async ({
  page,
}) => {
  const connection = await (
    await page.request.post("/api/providers", {
      headers,
      data: {
        name: "Workspace provider fixture",
        kind: "compatible",
        endpoint,
        local_endpoint: true,
        api_key: fixtureKey,
        storage: "session",
        models: [{ id: "test-chat", tools: true, context_window: 131072 }],
      },
    })
  ).json();
  const project = await (
    await page.request.post("/api/projects", {
      headers,
      data: { name: "Workspace selector test" },
    })
  ).json();
  const workspace = await (
    await page.request.post("/api/sandboxes", {
      headers,
      data: {
        project_id: project.id,
        name: "Test code space",
      },
    })
  ).json();
  const chat = await (
    await page.request.post("/api/text/chats", {
      headers,
      data: {
        title: "Workspace binding test",
        model_id: `provider:${connection.id}:test-chat`,
        assistant_enabled: false,
      },
    })
  ).json();
  expect(
    (
      await page.request.patch(`/api/text/chats/${chat.id}`, {
        headers,
        data: { workspace_id: workspace.id },
      })
    ).ok(),
  ).toBe(false);
  await page.addInitScript((id) => {
    localStorage.setItem("servus.chat", id);
    localStorage.setItem("servus.page", "text");
  }, chat.id);
  await page.goto("/");
  await goTo(page, "Chat");
  await openChatSettings(page, "Tools & workspace");
  await page.locator(".chat-workspace-panel summary").click();
  await expect(
    page.getByRole("combobox", { name: "Chat workspace" }),
  ).toBeDisabled();
  await page.request.patch(`/api/text/chats/${chat.id}`, {
    headers,
    data: { assistant_enabled: true },
  });
  await page.reload();
  await openChatSettings(page, "Tools & workspace");
  await page.locator(".chat-workspace-panel summary").click();
  await expect(
    page.getByRole("combobox", { name: "Chat workspace" }),
  ).toBeEnabled();
  await page.getByRole("combobox", { name: "Chat workspace" }).click();
  await expect(
    page.getByRole("option", { name: /Test code space.*access off/ }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  expect(
    (
      await page.request.patch(`/api/text/chats/${chat.id}`, {
        headers,
        data: { workspace_id: workspace.id },
      })
    ).ok(),
  ).toBe(false);
  await page.request.patch(`/api/sandboxes/${workspace.id}`, {
    headers,
    data: { assistant_enabled: true },
  });
  await page.locator(".chat-workspace-panel summary").click();
  await page.locator(".chat-workspace-panel summary").click();
  await chooseOption(
    page.getByRole("combobox", { name: "Chat workspace" }),
    workspace.id,
  );
  await expect(page.locator(".chat-workspace-panel summary")).toContainText(
    "Connected",
  );
  await page.reload();
  await openChatSettings(page, "Tools & workspace");
  await expect(page.locator(".chat-workspace-panel summary")).toContainText(
    "Connected",
  );
  await page.request.patch(`/api/text/chats/${chat.id}`, {
    headers,
    data: { assistant_enabled: false },
  });
  await page.reload();
  await openChatSettings(page, "Tools & workspace");
  await expect(page.locator(".chat-workspace-panel summary")).toContainText(
    "Paused",
  );
  await page.request.patch(`/api/text/chats/${chat.id}`, {
    headers,
    data: { assistant_enabled: true },
  });
  await page.reload();
  await openChatSettings(page, "Tools & workspace");
  await page.locator(".chat-workspace-panel summary").click();
  await chooseOption(
    page.getByRole("combobox", { name: "Chat workspace" }),
    "",
  );
  await expect(page.locator(".chat-workspace-panel summary")).toContainText(
    "Off",
  );
  expect(
    (await (await page.request.get(`/api/text/chats/${chat.id}`)).json())
      .workspace_id,
  ).toBeNull();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("combobox", { name: "Chat workspace" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../artifacts/chat-workspace-mobile.png",
    fullPage: true,
  });
  await page.request.post(`/api/providers/${connection.id}/delete`, {
    headers,
    data: { confirmation: "Workspace provider fixture" },
  });
});

test("connect, select, stream, stop and forget an API key without external requests", async ({
  page,
}) => {
  await page.goto("/");
  await goTo(page, "Models");
  await page.getByRole("tab", { name: "Cloud AI", exact: true }).click();
  await page.getByRole("button", { name: /^Another service/ }).click();
  await page
    .getByLabel("Connection name", { exact: true })
    .fill("UI test provider");
  await page.getByLabel("API base address", { exact: true }).fill(endpoint);
  await page
    .getByRole("checkbox", { name: /It runs on this computer/ })
    .check();
  await page.getByLabel("Provider API key", { exact: true }).fill(fixtureKey);
  await chooseOption(
    page.getByRole("combobox", { name: "Key storage", exact: true }),
    "session",
  );
  await page
    .getByRole("button", { name: "Save connection", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Choose models" }),
  ).toBeVisible();
  expect(generations).toBe(0);
  await page.getByRole("button", { name: "Show available models" }).click();
  await page.getByRole("option", { name: "test-chat", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add model", exact: true })
    .click();
  await page.getByRole("button", { name: "Save models", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const connections = await (await page.request.get("/api/providers")).json();
  const connection = connections.connections.find(
    (c: { name: string }) => c.name === "UI test provider",
  );
  expect(JSON.stringify(connections)).not.toContain(fixtureKey);
  expect(connection.credential_ref).toBeUndefined();
  await goTo(page, "Chat");
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "New chat", exact: true })
    .first()
    .click();
  await chooseOption(
    page.getByRole("combobox", { name: "Chat model" }),
    `provider:${connection.id}:test-chat`,
  );
  await expect(
    page.getByText(
      "What you write goes to UI test provider, which may charge for it.",
      { exact: true },
    ),
  ).toBeVisible();
  await page.getByLabel("Message", { exact: true }).fill("A test reply");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByRole("article", { name: "Model reply" }).first(),
  ).toContainText("Hello from the test provider");
  await expect(page.getByRole("button", { name: "Stop reply" })).toHaveCount(0);
  expect(generations).toBe(1);
  await page.getByLabel("Message", { exact: true }).fill("slow reply");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByRole("article", { name: "Model reply" }).last(),
  ).toContainText("Hello from the test provider");
  await page.getByRole("button", { name: "Stop reply" }).click();
  await expect(page.getByRole("button", { name: "Stop reply" })).toHaveCount(0);
  const chatId = await page.evaluate(() => localStorage.getItem("servus.chat"));
  const chat = await (
    await page.request.get(`/api/text/chats/${chatId}`)
  ).json();
  // Soft, so the rest of the journey is still checked when this is wrong.
  expect.soft(chat.messages.at(-1).status).toBe("outcome_unknown");
  expect(chat.model_ref.kind).toBe("provider");
  const usage = await (await page.request.get("/api/providers/usage")).json();
  expect(
    usage.some((r: { status: string }) => r.status === "outcome_unknown"),
  ).toBe(true);
  await goTo(page, "Models");
  await page.getByRole("tab", { name: "Cloud AI", exact: true }).click();
  const card = page
    .getByRole("region", { name: "Cloud AI" })
    .getByRole("listitem")
    .filter({ hasText: "UI test provider" });
  await expect(card).toContainText("Ready, 1 model");
  expect(
    (
      await page.request.delete(`/api/providers/${connection.id}/key`, {
        headers,
      })
    ).ok(),
  ).toBe(true);
  await page.reload();
  await expect(card).toContainText("Turned off");
  await expect(
    card.getByRole("button", { name: "Chat with UI test provider" }),
  ).toBeDisabled();
  await card
    .getByRole("button", { name: "Options for UI test provider" })
    .click();
  await page.getByRole("menuitem", { name: "Turn on" }).click();
  await expect(card).toContainText("Needs your key again");
  await expect(card.getByRole("button", { name: "Paste key" })).toBeVisible();
  await card
    .getByRole("button", { name: "Options for UI test provider" })
    .click();
  await page.getByRole("menuitem", { name: "Disconnect" }).click();
  const confirm = page.getByRole("dialog", {
    name: "Disconnect UI test provider?",
  });
  await expect(confirm).toContainText("Your chats stay.");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(card).toHaveCount(1);
  await card
    .getByRole("button", { name: "Options for UI test provider" })
    .click();
  await page.getByRole("menuitem", { name: "Disconnect" }).click();
  await confirm
    .getByRole("button", { name: "Disconnect", exact: true })
    .click();
  await expect(card).toHaveCount(0);
  expect((await page.request.get(`/api/text/chats/${chatId}`)).ok()).toBe(true);
  expect(
    JSON.stringify(await page.evaluate(() => ({ ...localStorage }))),
  ).not.toContain(fixtureKey);
});
