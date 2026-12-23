import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "./fixtures";
import { expectSearchLayout } from "./search-helpers";

async function openPerformance(page: Page) {
  const menu = page.getByRole("button", { name: "Open menu", exact: true });
  await page.locator(".app-settings-button").waitFor({ state: "attached" });
  if (await menu.isVisible()) await menu.click();
  await page.locator(".app-settings-button").click();
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("button", { name: "Performance", exact: true })
    .click();
}

const headers = { "X-Servus-Client": "1" };
test("older running backends explain the required restart", async ({
  page,
}) => {
  await page.route("**/api/system/resources", (route) =>
    route.fulfill({ status: 404, json: { detail: "Not Found" } }),
  );
  await page.goto("/");
  await openPerformance(page);
  await expect(page.getByRole("alert")).toHaveText(
    "Restart Servus to enable system usage presets. Your saved work is kept.",
  );
  await expect(
    page.getByRole("radio", { name: "A lot", exact: true }),
  ).toBeDisabled();
});
test.afterEach(async ({ request }) => {
  await request.put("/api/system/resources", {
    headers,
    data: { level: "moderate" },
  });
});

test("usage presets save immediately, survive reload, and stay in Settings", async ({
  page,
  request,
}) => {
  await request.put("/api/system/resources", {
    headers,
    data: { level: "moderate" },
  });
  await page.goto("/");
  await openPerformance(page);
  const group = page.getByRole("group", {
    name: "Computer usage",
    exact: true,
  });
  await expect(
    group.getByRole("radio", { name: "Balanced", exact: true }),
  ).toBeChecked();
  await expect(group).toContainText("65%");
  await group.getByText("A lot", { exact: true }).click();
  await expect(
    group.getByRole("radio", { name: "A lot", exact: true }),
  ).toBeChecked();
  await expect
    .poll(
      async () =>
        (await (await request.get("/api/system/resources")).json()).level,
    )
    .toBe("high");
  await page.reload();
  await openPerformance(page);
  await expect(
    group.getByRole("radio", { name: "A lot", exact: true }),
  ).toBeChecked();
  // The arrow keys choose too, as in any group of radio buttons.
  await group.getByRole("radio", { name: "A lot", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    group.getByRole("radio", { name: "A little", exact: true }),
  ).toBeChecked();
});

test("failed preset saves preserve the selected value", async ({
  page,
  request,
}) => {
  await request.put("/api/system/resources", {
    headers,
    data: { level: "moderate" },
  });
  await page.route("**/api/system/resources", (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({ status: 400, json: { detail: "Storage unavailable" } })
      : route.continue(),
  );
  await page.goto("/");
  await openPerformance(page);
  const group = page.getByRole("group", {
    name: "Computer usage",
    exact: true,
  });
  await expect(
    group.getByRole("radio", { name: "Balanced", exact: true }),
  ).toBeChecked();
  await group.getByText("A lot", { exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Storage unavailable");
  await expect(
    group.getByRole("radio", { name: "Balanced", exact: true }),
  ).toBeChecked();
});

test("chat search shows pending work, ignores stale replies, and clears without losing focus", async ({
  page,
}) => {
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const summary = (id: string, title: string) => ({
    id,
    title,
    preview: "Search fixture",
    model_id: null,
    updated_at: "2026-11-21",
    archived: false,
    active: false,
    context_chat_ids: [],
    message_count: 0,
  });
  await page.route("**/api/text/chats/page?*", async (route) => {
    const query = new URL(route.request().url()).searchParams.get("q") || "";
    if (query === "older") await held;
    await route.fulfill({
      json: {
        items: [
          summary(
            query || "all",
            query === "older"
              ? "Stale match"
              : query === "newer"
                ? "Current match"
                : "All conversations",
          ),
        ],
        next_cursor: null,
        total: 1,
      },
    });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Chat list options", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Search chats" }).click();
  const search = page.getByRole("textbox", {
    name: "Search chats",
    exact: true,
  });
  await search.fill("older");
  await expect(page.locator(".chat-search")).toHaveAttribute(
    "aria-busy",
    "true",
  );
  await page.waitForTimeout(250);
  await search.fill("newer");
  await expect(page.locator(".chat-list-item")).toContainText("Current match");
  release!();
  await expect(page.locator(".chat-search")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await expect(page.locator(".chat-list-item")).toContainText("Current match");
  await expectSearchLayout(page.locator(".chat-search"));
  await page
    .locator(".chat-search")
    .getByRole("button", { name: "Clear search" })
    .click();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(page.locator(".chat-list-item")).toContainText(
    "All conversations",
  );
  await search.fill("anything");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
});

for (const theme of ["dark", "light"])
  test(`search and usage controls fit narrow ${theme} layouts`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(
      (theme) => localStorage.setItem("servus.theme", theme),
      theme,
    );
    await page.goto("/");
    await openPerformance(page);
    await expect(
      page.getByRole("radio", { name: "Balanced", exact: true }),
    ).toBeChecked();
    const bounds = await page.locator(".resource-levels").evaluate((node) => ({
      width: node.scrollWidth,
      client: node.clientWidth,
    }));
    expect(bounds.width).toBeLessThanOrEqual(bounds.client + 1);
    const results = await new AxeBuilder({ page })
      .include(".settings-modal")
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(results.violations).toEqual([]);
    await page.screenshot({
      path: `../artifacts/usage-search-2026-11-21/settings-${theme}.png`,
    });
  });
