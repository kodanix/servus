import { test, expect } from "./fixtures";
import { readFileSync } from "node:fs";

for (const language of ["en", "hu", "ar"])
  test(`main pages and phone navigation resize without hiding controls in ${language}`, async ({
    page,
  }) => {
    test.setTimeout(120000);
    const labels = JSON.parse(
      readFileSync(`src/shared/i18n/locales/${language}.json`, "utf8"),
    );
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(
      (language) => localStorage.setItem("servus.language", language),
      language,
    );
    await page.goto("/");
    for (const width of [320, 390, 768, 1024, 1440, 2200]) {
      await page.setViewportSize({ width, height: 844 });
      for (const [name, id] of [
        ["Chat", "text"],
        ["Projects", "projects"],
        ["Tasks", "tasks"],
        ["Train", "train"],
        ["Automation", "automation"],
        ["Models", "models"],
        ["Extensions", "extensions"],
        ["Insights", "insights"],
      ]) {
        const button = page
          .locator(".sidebar")
          .getByRole("button", { name: labels[name], exact: true });
        await button.focus();
        await button.press("Enter");
        await expect
          .poll(() => page.evaluate(() => localStorage.getItem("servus.page")))
          .toBe(id);
        await expect(page.locator("main").first()).toBeVisible();
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            ),
        );
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          `${name} at ${width}`,
        ).toBeLessThanOrEqual(width + 1);
        await expect(page.locator(".app-settings-button")).toBeInViewport();
        if (width <= 650) {
          const layout = await page.locator(".sidebar").evaluate((element) => {
            const nav = element.querySelector("nav")!.getBoundingClientRect();
            const footer = element
              .querySelector(".sidebar-bottom")!
              .getBoundingClientRect();
            return {
              navWidth: nav.width,
              navBottom: nav.bottom,
              footerTop: footer.top,
              footerBottom: footer.bottom,
            };
          });
          expect(layout.navWidth).toBeGreaterThanOrEqual(width - 20);
          expect(layout.footerTop).toBeGreaterThanOrEqual(layout.navBottom);
          expect(layout.footerBottom).toBeLessThanOrEqual(844);
        }
      }
    }
    await page.setViewportSize({ width: 320, height: 700 });
    await page.locator(".app-settings-button").click();
    const settings = page.locator(".app-settings-modal");
    await expect(settings).toBeVisible();
    expect(
      await settings.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    await expect(settings.getByRole("radio")).toHaveCount(3);
    const widths = await settings
      .locator(".resource-level strong")
      .evaluateAll((elements) =>
        elements.map((el) => el.getBoundingClientRect().width),
      );
    expect(Math.min(...widths)).toBeGreaterThan(100);
    expect(errors).toEqual([]);
  });
