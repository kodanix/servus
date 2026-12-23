import { test, expect, type Page } from "./fixtures";
import { chooseOption } from "./select-helper";
import { chatResponse } from "./chat-helpers";

type ChatFixture = Record<string, any> & { id: string; model_id: string };
async function fixture(page: Page) {
  const models = ["a", "b"].map((id) => ({
    id,
    name: `Model ${id.toUpperCase()}`,
    family: "qwen2",
    size_bytes: 1000,
    source: "local",
  }));
  const chats: ChatFixture[] = ["a", "b", "c"].map((id) => ({
    id,
    title: `Conversation ${id.toUpperCase()}`,
    model_id: id === "b" ? "b" : "a",
    context_window: 4096,
    context_mode: "auto",
    max_tokens: 128,
    temperature: 0.7,
    system_prompt: "",
    messages: [],
    context_chat_ids: [],
    archived: false,
    updated_at: new Date().toISOString(),
    folder: "fixture",
    message_count: 0,
    preview: "",
    active: false,
  }));
  let focus: Record<string, any> | null = null;
  const requests: string[] = [];
  const activations: string[] = [];
  await page.route("**/api/text/models", (route) =>
    route.fulfill({ json: models }),
  );
  await page.route("**/api/providers/models", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/text/chats", (route) =>
    route.fulfill({ json: chats }),
  );
  await page.route("**/api/text/chats/*", async (route) => {
    const id = route.request().url().split("/").at(-1);
    const chat = chats.find((c) => c.id === id)!;
    if (route.request().method() === "PATCH")
      Object.assign(chat, route.request().postDataJSON());
    await route.fulfill({ json: chat });
  });
  await page.route("**/api/text/chats/page?*", (route) =>
    route.fulfill({
      json: { items: chats, next_cursor: null, total: chats.length },
    }),
  );
  await page.route("**/api/text/chats/*/updates*", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    return route.fulfill({
      json: chatResponse(
        route.request().url(),
        chats.find((chat) => chat.id === id)!,
      ),
    });
  });
  await page.route("**/api/runtime", (route) =>
    route.fulfill({
      json: {
        alive: !!focus,
        busy: false,
        server_pid: 1,
        pid: focus ? 2 : null,
        idle_minutes: 0,
        idle_seconds: 0,
        chat_focus: focus,
        loaded_id: focus?.model_id,
        model_name: focus ? `Model ${focus.model_id.toUpperCase()}` : null,
      },
    }),
  );
  await page.route("**/api/runtime/unload", (route) => {
    focus = null;
    return route.fulfill({
      json: {
        alive: false,
        busy: false,
        server_pid: 1,
        idle_minutes: 0,
        idle_seconds: 0,
        chat_focus: null,
      },
    });
  });
  await page.route("**/api/text/chats/*/activate", async (route) => {
    activations.push(route.request().url());
    await route.fulfill({ status: 202, json: {} });
  });
  await page.route("**/api/text/chats/*/messages", async (route) => {
    const id = route.request().url().split("/").at(-2)!;
    requests.push(id);
    const chat = chats.find((c) => c.id === id)!;
    focus = {
      chat_id: id,
      chat_title: chat.title,
      model_id: chat.model_id,
      phase: "ready",
      error: null,
    };
    chat.messages.push(
      {
        id: `user-${requests.length}`,
        role: "user",
        content: route.request().postDataJSON().content,
        status: "completed",
      },
      {
        id: `reply-${requests.length}`,
        role: "assistant",
        content: "Saved reply",
        status: "completed",
        model_name: `Model ${chat.model_id.toUpperCase()}`,
      },
    );
    await route.fulfill({ status: 202, json: chat });
  });
  await page.addInitScript(() => {
    localStorage.setItem("servus.page", "text");
    localStorage.setItem("servus.chat", "a");
  });
  await page.goto("/");
  return { requests, activations, focus: () => focus, chats };
}

test("opening chats, changing models and drafting never activate a model", async ({
  page,
}) => {
  const state = await fixture(page);
  await page.getByLabel("Message", { exact: true }).fill("An unsent draft");
  await page.waitForTimeout(2300); // Covers repeated chat, model and runtime polling.
  await page
    .locator(".chat-list-item")
    .filter({ hasText: "Conversation B" })
    .click();
  await chooseOption(page.getByLabel("Chat model", { exact: true }), "a");
  await expect.poll(() => state.chats[1].model_id).toBe("a");
  expect(state.requests).toEqual([]);
  expect(state.activations).toEqual([]);
  expect(state.focus()).toBeNull();
  expect(state.chats.every((c) => !c.messages.length)).toBe(true);
});

test("last sent chat stays active while browsing and changes on the next send", async ({
  page,
}) => {
  const state = await fixture(page);
  await page.getByLabel("Message", { exact: true }).fill("Hello A");
  await page.getByLabel("Message", { exact: true }).press("Enter");
  await expect.poll(() => state.requests).toEqual(["a"]);
  await page
    .locator(".chat-list-item")
    .filter({ hasText: "Conversation B" })
    .click();
  await page.getByLabel("Message", { exact: true }).waitFor();
  expect(state.focus()?.chat_id).toBe("a");
  await page.getByLabel("Message", { exact: true }).fill("Hello B");
  await page.getByLabel("Message", { exact: true }).press("Enter");
  await expect.poll(() => state.requests).toEqual(["a", "b"]);
  expect(state.focus()?.chat_id).toBe("b");
  await page
    .locator(".chat-list-item")
    .filter({ hasText: "Conversation C" })
    .click();
  await page.waitForTimeout(2300);
  expect(state.focus()?.chat_id).toBe("b");
  expect(state.activations).toEqual([]);
});

test("explicit unload is not undone by chat polling", async ({ page }) => {
  const state = await fixture(page);
  await page.getByLabel("Message", { exact: true }).fill("Hello");
  await page.getByLabel("Message", { exact: true }).press("Enter");
  await expect.poll(() => state.requests).toEqual(["a"]);
  await page.getByRole("button", { name: "App settings", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("button", { name: "Performance", exact: true })
    .click();
  await page.getByRole("button", { name: "Put to sleep", exact: true }).click();
  await expect.poll(() => state.focus()).toBeNull();
  await page.waitForTimeout(2300);
  expect(state.requests).toEqual(["a"]);
  expect(state.activations).toEqual([]);
});
