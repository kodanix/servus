import { goTo } from "./nav-helpers";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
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
  await goTo(page, "Add-ons");
  const tab = page.getByRole("tab", {
    name: "What Servus can do",
    exact: true,
  });
  await tab.click();
  const panel = page.getByRole("tabpanel", { name: "What Servus can do" });
  await expect(panel.locator("[data-tool]")).toHaveCount(definitions.length);
  expect(
    await panel
      .locator("[data-tool]")
      .evaluateAll((elements) =>
        elements.map((el) => el.getAttribute("data-tool")).sort(),
      ),
  ).toEqual(definitions.map((tool: { name: string }) => tool.name).sort());
  await expect(panel.locator('[data-category="other"]')).toHaveCount(0);
  await panel
    .getByRole("textbox", { name: "Search", exact: true })
    .fill("web_search");
  await expect(panel.locator("[data-tool]")).toHaveCount(1);
  await expect(panel.locator('[data-tool="web_search"]')).toBeVisible();
  await panel
    .getByRole("textbox", { name: "Search", exact: true })
    .press("Escape");
  await expect(panel.locator("[data-tool]")).toHaveCount(definitions.length);
  await expect(
    panel.locator(
      '[data-category="code"] [data-tool="propose_repository_patch"]',
    ),
  ).toContainText("Propose code changes");
  await panel
    .getByRole("textbox", { name: "Search", exact: true })
    .fill("not-a-real-tool");
  await expect(panel).toContainText("Nothing found.");
  await tab.focus();
  await tab.press("ArrowLeft");
  await expect(
    page.getByRole("tab", { name: "Connections", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("button", { name: "New connection", exact: true }),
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
  await goTo(page, "Add-ons");
  await page
    .getByRole("tab", {
      name: "What Servus can do",
      exact: true,
    })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "This list could not be loaded.",
  );
  ready = true;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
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
        .getByRole("tab", { name: labels["What Servus can do"], exact: true })
        .click();
      await expect(page.locator('[data-tool="web_search"]')).toBeVisible();
      for (const width of [320, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(
          page.getByRole("tab", {
            name: labels["What Servus can do"],
            exact: true,
          }),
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
