import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { chooseOption } from "./select-helper";
import { readFileSync } from "node:fs";

test("chat tools mirror the server, search and filter without running actions", async ({
  page,
  request,
}) => {
  const definitions = await (await request.get("/api/assistant/tools")).json();
  const mutations: string[] = [];
  page.on("request", (request) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method()))
      mutations.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Extensions", exact: true }).click();
  const tab = page.getByRole("tab", { name: "Chat Tools", exact: true });
  await tab.click();
  const panel = page.getByRole("tabpanel", { name: "Chat Tools" });
  await expect(panel.locator(".chat-tool")).toHaveCount(definitions.length);
  expect(
    await panel
      .locator(".chat-tool")
      .evaluateAll((elements) =>
        elements.map((el) => el.getAttribute("data-tool")).sort(),
      ),
  ).toEqual(definitions.map((tool: { name: string }) => tool.name).sort());
  await expect(panel.locator('[data-category="other"]')).toHaveCount(0);
  await panel
    .getByRole("textbox", { name: "Search chat tools" })
    .fill("web_search");
  await expect(panel.locator(".chat-tool")).toHaveCount(1);
  const tool = panel.locator('[data-tool="web_search"]');
  await expect(tool).toContainText("Search the public web");
  await expect(tool).toContainText("Read only");
  await tool.locator("summary").click();
  const definition = JSON.parse(await tool.locator("pre").innerText());
  expect(definition).toEqual(
    definitions.find((tool: { name: string }) => tool.name === "web_search"),
  );
  await panel
    .getByRole("textbox", { name: "Search chat tools" })
    .press("Escape");
  await chooseOption(
    panel.getByRole("combobox", { name: "Tool category" }),
    "code",
  );
  await expect(panel.locator(".chat-tool-group")).toHaveCount(1);
  await expect(
    panel.locator('[data-tool="propose_repository_patch"]'),
  ).toContainText("Propose code changes");
  await panel
    .getByRole("textbox", { name: "Search chat tools" })
    .fill("not-a-real-tool");
  await expect(panel).toContainText("No matches");
  await tab.focus();
  await tab.press("ArrowLeft");
  await expect(
    page.getByRole("tab", { name: "MCP connections", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Add MCP server", exact: true }),
  ).toBeVisible();
  expect(mutations).toEqual([]);
});

test("tool discovery recovers from errors and includes new server capabilities", async ({
  page,
}) => {
  let ready = false;
  await page.route("**/api/assistant/tools", (route) =>
    ready
      ? route.fulfill({
          json: [
            {
              name: "future_capability",
              description: "A new server capability.",
              mutates: false,
              network: false,
              input_schema: { type: "object" },
            },
          ],
        })
      : route.fulfill({
          status: 503,
          json: { detail: "Temporarily unavailable" },
        }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Extensions", exact: true }).click();
  await page.getByRole("tab", { name: "Chat Tools", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Chat tools could not be loaded.",
  );
  ready = true;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.locator('[data-category="other"]')).toContainText(
    "future capability",
  );
  await expect(page.getByRole("alert")).toHaveCount(0);
});

for (const language of ["en", "hu", "ar"])
  for (const theme of ["dark", "light"])
    test(`${language} chat tools fit narrow and wide ${theme} layouts`, async ({
      page,
    }) => {
      const labels = JSON.parse(
        readFileSync(`src/shared/i18n/locales/${language}.json`, "utf8"),
      );
      await page.addInitScript(
        ({ language, theme }) => {
          localStorage.setItem("servus.language", language);
          localStorage.setItem("servus.theme", theme);
          localStorage.setItem("servus.page", "extensions");
        },
        { language, theme },
      );
      await page.goto("/");
      await page
        .getByRole("tab", { name: labels["Chat Tools"], exact: true })
        .click();
      await expect(page.locator('[data-tool="web_search"]')).toBeVisible();
      for (const width of [320, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(
          page.getByRole("tab", { name: labels["Chat Tools"], exact: true }),
        ).toBeInViewport();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width + 1);
        const overflows = await page
          .locator(".chat-tool-group")
          .evaluateAll(
            (elements) =>
              elements.filter((el) => el.scrollWidth > el.clientWidth + 1)
                .length,
          );
        expect(overflows).toBe(0);
      }
      await page.setViewportSize({ width: 320, height: 844 });
      const axe = await new AxeBuilder({ page })
        .include(".extensions-page")
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      expect(axe.violations).toEqual([]);
      await page.screenshot({
        path: `../artifacts/tools-responsive-2026-11-22/tools-${language}-${theme}.png`,
      });
    });
