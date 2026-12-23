import { test, expect, type Page } from "./fixtures";
import { chatResponse } from "./chat-helpers";
import { expectSearchLayout } from "./search-helpers";

async function fixture(page: Page, messageCount = 124, conversationCount = 1) {
  const messages = Array.from({ length: messageCount }, (_, index) => ({
    id: `history-${index}`,
    role: index % 2 ? "assistant" : "user",
    status: "completed",
    created_at: "2026-01-01",
    content:
      `Message ${index}. ` +
      (index === 3 || index === 91 ? "UNIQUE_NEEDLE. " : "") +
      (index % 7 === 1
        ? "A longer variable height paragraph with useful text.\n\n".repeat(12)
        : "Short readable text."),
  }));
  messages[messageCount - 1].content =
    "Tail message. " +
    "Streaming paragraph with visible context.\n\n".repeat(50);
  const doc = "d".repeat(32),
    digest = "a".repeat(64);
  Object.assign(messages[messageCount - 1], {
    document_sources: [
      {
        citation: `[D:${doc}:aaaaaaaaaa:0]`,
        document_id: doc,
        name: "Price quotation.txt",
        locator: "Lines 1–20",
        text: "Supplier Acme; price 400 EUR",
        sha256: digest,
        source_url: "https://invalid.example/never-follow",
      },
      { document_id: null, citation: 42 },
    ],
    prompt_cached_tokens: 120,
    prompt_processed_tokens: 25,
  });
  const chat = {
    id: "history-chat",
    title: "Long history fixture",
    model_id: "history-model",
    context_window: 4096,
    max_tokens: 512,
    temperature: 0.7,
    system_prompt: "",
    context_chat_ids: [],
    archived: false,
    updated_at: "2026-01-01",
    folder: "fixture",
    messages,
    message_count: messages.length,
    preview: "",
    active: false,
  };
  const chats = Array.from({ length: conversationCount }, (_, index) =>
    index === 0
      ? chat
      : {
          ...chat,
          id: `history-chat-${index}`,
          title: `Conversation ${index}`,
        },
  );
  const consoleErrors: string[] = [];
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  await page.route("**/api/text/models", (route) =>
    route.fulfill({
      json: [
        {
          id: "history-model",
          name: "Fixture model",
          family: "qwen2",
          size_bytes: 1000,
          source: "local",
        },
      ],
    }),
  );
  await page.route("**/api/providers/models", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/insights/warnings/*", (route) =>
    route.fulfill({ json: { warnings: [] } }),
  );
  await page.route("**/api/text/chats", (route) =>
    route.fulfill({ json: chats }),
  );
  await page.route("**/api/text/chats/page?*", (route) =>
    route.fulfill({
      json: { items: chats, next_cursor: null, total: chats.length },
    }),
  );
  await page.route(
    /\/api\/text\/chats\/history-chat(?:-\d+)?(?:\/updates)?(?:\?.*)?$/,
    (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const id = new URL(route.request().url()).pathname.split("/")[4];
      const selected = chats.find((item) => item.id === id);
      return selected
        ? route.fulfill({ json: chatResponse(route.request().url(), selected) })
        : route.fulfill({ status: 404 });
    },
  );
  await page.addInitScript(() => {
    localStorage.setItem("servus.page", "text");
    localStorage.setItem("servus.chat", "history-chat");
    localStorage.setItem("servus.language", "en");
    const sources: { onmessage: ((event: { data: string }) => void) | null }[] =
      [];
    class FixtureEvents {
      onmessage: ((event: { data: string }) => void) | null = null;
      onerror = null;
      constructor() {
        sources.push(this);
      }
      close() {
        const index = sources.indexOf(this);
        if (index >= 0) sources.splice(index, 1);
      }
    }
    Object.assign(window, {
      EventSource: FixtureEvents,
      updateHistoryFixture: () =>
        sources.forEach((source) =>
          source.onmessage?.({
            data: JSON.stringify({
              version: Date.now(),
              reset: false,
              records: [["chat", "history-chat"]],
            }),
          }),
        ),
    });
  });
  await page.goto("/");
  await expect(page.locator(".chat-rename-title")).toContainText(chat.title);
  await expect(
    page.locator(`[data-message-index="${messageCount - 1}"]`),
  ).toBeVisible();
  const update = async () =>
    page.evaluate(() =>
      (
        window as unknown as { updateHistoryFixture: () => void }
      ).updateHistoryFixture(),
    );
  return { chat, update, consoleErrors, doc, digest };
}

async function bottomDistance(page: Page) {
  return page
    .locator(".chat-scroll")
    .evaluate(
      (element) =>
        element.scrollHeight - element.scrollTop - element.clientHeight,
    );
}

for (const { width, height, messages } of [
  { width: 1440, height: 900, messages: 36 },
  { width: 800, height: 600, messages: 36 },
  { width: 390, height: 844, messages: 36 },
  { width: 1440, height: 900, messages: 124 },
])
  test(`chat list scrolling stays contained at ${width}px with ${messages} messages`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const { consoleErrors } = await fixture(page, messages, 48);
    const rail = page.locator(".sidebar");
    const list = page.locator(".chat-list");
    const history = page.locator(".chat-scroll");
    async function showConversations() {
      const menu = page.getByRole("button", { name: "Open menu", exact: true });
      if (
        (await menu.isVisible()) &&
        (await menu.getAttribute("aria-expanded")) === "false"
      )
        await menu.click();
    }
    await showConversations();
    await page.locator(".chat-list-item").nth(1).click();
    await expect(page.locator(".chat-rename-title")).toContainText(
      "Conversation 1",
    );
    await expect.poll(() => bottomDistance(page)).toBeLessThan(4);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollHeight))
      .toBeLessThanOrEqual(height + 1);

    await showConversations();
    const historyBefore = await history.evaluate((el) => el.scrollTop);
    await list.hover();
    await page.mouse.wheel(0, 500);
    await expect
      .poll(() => list.evaluate((el) => el.scrollTop))
      .toBeGreaterThan(0);
    await page.locator(".chat-list-item").last().focus();
    await page.keyboard.press("PageDown");
    await page.mouse.wheel(0, 5000);
    await page.waitForTimeout(200);
    await page.mouse.wheel(0, 5000);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(await history.evaluate((el) => el.scrollTop)).toBe(historyBefore);
    await expect(
      rail.getByRole("button", { name: "Chat list options" }),
    ).toBeInViewport();

    const closeMenu = page.getByRole("button", {
      name: "Close menu",
      exact: true,
    });
    // The rest of the page beside the open menu closes it.
    if (await closeMenu.isVisible())
      await closeMenu.click({ position: { x: width - 10, y: 300 } });
    await history.hover();
    await page.mouse.wheel(0, -500);
    await expect
      .poll(() => history.evaluate((el) => el.scrollTop))
      .toBeLessThan(historyBefore - 100);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator(".chat-composer")).toBeInViewport();
    expect(consoleErrors).toEqual([]);
  });

test("long variable history stays bounded and searches older matches accurately", async ({
  page,
}) => {
  const { consoleErrors } = await fixture(page);
  await expect.poll(() => bottomDistance(page)).toBeLessThan(3);
  expect(await page.locator(".chat-message").count()).toBeLessThan(30);
  const search = page.getByRole("textbox", {
    name: "Search this conversation",
    exact: true,
  });
  await search.fill("UNIQUE_NEEDLE");
  await expectSearchLayout(page.locator(".history-search"));
  await search.press("Enter");
  const first = page.locator('[data-message-index="3"]');
  await expect(first).toBeInViewport();
  await expect(first).toHaveClass(/history-match/);
  const positions = await page.locator(".chat-scroll").evaluate((scroll) => {
    const first = scroll
      .querySelector('[data-message-index="3"]')!
      .getBoundingClientRect();
    return {
      middle: first.top + first.height / 2,
      viewport: scroll.getBoundingClientRect().top + scroll.clientHeight / 2,
    };
  });
  expect(Math.abs(positions.middle - positions.viewport)).toBeLessThan(10);
  await search.press("Enter");
  await expect(page.locator('[data-message-index="91"]')).toBeInViewport();
  await search.press("Shift+Enter");
  await expect(first).toBeInViewport();
  expect(consoleErrors).toEqual([]);
});

test("streamed tall replies follow bottom but do not pull a reader down", async ({
  page,
}) => {
  const { chat, update, consoleErrors } = await fixture(page);
  chat.messages[123].status = "running";
  chat.messages[123].content += "\n\nNew streamed text.\n\n".repeat(30);
  await update();
  await expect.poll(() => bottomDistance(page)).toBeLessThan(4);
  await page.locator(".chat-scroll").evaluate((scroll) => {
    scroll.scrollTop -= 700;
  });
  await expect(
    page.getByRole("button", { name: "Latest message", exact: true }),
  ).toBeVisible();
  const before = await page
    .locator(".chat-scroll")
    .evaluate((scroll) => scroll.scrollTop);
  chat.messages[123].content +=
    "\n\nMore content after the reading position.\n\n".repeat(20);
  await update();
  await expect(page.locator('[data-message-index="123"]')).toContainText(
    "More content after the reading position.",
  );
  await page.waitForTimeout(350);
  const after = await page
    .locator(".chat-scroll")
    .evaluate((scroll) => scroll.scrollTop);
  expect(Math.abs(after - before)).toBeLessThan(6);
  expect(await bottomDistance(page)).toBeGreaterThan(600);
  await page
    .getByRole("button", { name: "Latest message", exact: true })
    .click();
  await expect.poll(() => bottomDistance(page)).toBeLessThan(4);
  expect(consoleErrors).toEqual([]);
});

test("narrow history has safe versioned document sources and citation copying", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const { doc, digest, consoleErrors } = await fixture(page);
  const tail = page.locator('[data-message-index="123"]');
  await tail.getByText("Document sources", { exact: false }).click();
  const source = tail.getByRole("link", {
    name: "Price quotation.txt · Lines 1–20",
  });
  await expect(source).toHaveAttribute(
    "href",
    `/api/documents/${doc}/source?sha256=${digest}`,
  );
  await tail
    .getByRole("button", { name: "Copy with citation", exact: true })
    .click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "Supplier Acme; price 400 EUR",
  );
  expect(await tail.locator(".message-document-sources > div").count()).toBe(1);
  expect(
    await page
      .locator(".chat-scroll")
      .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
  ).toBeTruthy();
  expect(
    await page
      .locator("body")
      .evaluate((element) => element.scrollWidth <= window.innerWidth + 1),
  ).toBeTruthy();
  await page
    .getByRole("textbox", { name: "Search this conversation", exact: true })
    .fill("UNIQUE_NEEDLE");
  await page
    .getByRole("textbox", { name: "Search this conversation", exact: true })
    .press("Enter");
  await expect(page.locator('[data-message-index="3"]')).toBeInViewport();
  expect(
    await page
      .locator(".history-search")
      .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
  ).toBeTruthy();
  await page.screenshot({ path: "../artifacts/chat-history-mobile.png" });
  expect(consoleErrors).toEqual([]);
});
