import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { expectSearchLayout } from "./search-helpers";

const headers = { "X-Servus-Client": "1" };
test("older running backends explain the required restart", async ({
  page,
}) => {
  await page.route("**/api/system/resources", (route) =>
    route.fulfill({ status: 404, json: { detail: "Not Found" } }),
  );
  await page.goto("/");
  await page.locator(".app-settings-button").click();
  await expect(page.getByRole("alert")).toHaveText(
    "Restart Servus to enable system usage presets. Your saved work is kept.",
  );
  await expect(
    page.getByRole("radio", { name: "High", exact: true }),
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
  await page.locator(".app-settings-button").click();
  const group = page.getByRole("group", { name: "System usage", exact: true });
  await expect(
    group.getByRole("radio", { name: "Moderate", exact: true }),
  ).toBeChecked();
  await expect(group).toContainText("65%");
  await group.getByRole("radio", { name: "High", exact: true }).check();
  await expect(
    group.getByRole("radio", { name: "High", exact: true }),
  ).toBeChecked();
  await expect
    .poll(
      async () =>
        (await (await request.get("/api/system/resources")).json()).level,
    )
    .toBe("high");
  await page.reload();
  await page.locator(".app-settings-button").click();
  await expect(
    group.getByRole("radio", { name: "High", exact: true }),
  ).toBeChecked();
  await group.getByRole("radio", { name: "Low", exact: true }).check();
  await expect(
    group.getByRole("radio", { name: "Low", exact: true }),
  ).toBeChecked();
  await page.getByText("What does this control?", { exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "GPU activity can still reach 100%",
  );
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
  await page.locator(".app-settings-button").click();
  const group = page.getByRole("group", { name: "System usage", exact: true });
  await expect(
    group.getByRole("radio", { name: "Moderate", exact: true }),
  ).toBeChecked();
  await group.getByRole("radio", { name: "High", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Storage unavailable");
  await expect(
    group.getByRole("radio", { name: "Moderate", exact: true }),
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
    await page.locator(".app-settings-button").click();
    await expect(
      page.getByRole("radio", { name: "Moderate", exact: true }),
    ).toBeChecked();
    const bounds = await page.locator(".resource-levels").evaluate((node) => ({
      width: node.scrollWidth,
      client: node.clientWidth,
    }));
    expect(bounds.width).toBeLessThanOrEqual(bounds.client + 1);
    const results = await new AxeBuilder({ page })
      .include(".app-settings-modal")
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(results.violations).toEqual([]);
    await page.screenshot({
      path: `../artifacts/usage-search-2026-11-21/settings-${theme}.png`,
    });
  });
