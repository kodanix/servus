import { test, expect } from "./fixtures";
import { readFileSync } from "node:fs";

for (const language of ["en", "hu", "ar"])
  test(`main pages and phone navigation resize without hiding controls in ${language}`, async ({
    page,
  }) => {
    test.setTimeout(180000);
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
    const sidebar = page.locator(".sidebar");
    const settingsButton = page.locator(".app-settings-button");
    const openMenu = page.getByRole("button", {
      name: labels["Open menu"],
      exact: true,
    });
    const place = (name: string) =>
      sidebar
        .getByRole("navigation")
        .getByRole("button", { name: labels[name], exact: true });
    await expect(sidebar).toBeVisible();
    for (const width of [320, 390, 768, 1024, 1440, 2200]) {
      await page.setViewportSize({ width, height: 844 });
      const phone = width <= 760;
      for (const [name, id] of [
        ["Chat", "text"],
        ["Create", "projects"],
        ["Files", "files"],
        ["Models", "models"],
        ["Tasks", "tasks"],
        ["Automations", "automation"],
        ["Train", "train"],
        ["Add-ons", "extensions"],
        ["Performance", "insights"],
      ]) {
        if (phone) {
          await expect(sidebar).toBeHidden();
          await expect(openMenu).toBeInViewport({ ratio: 1 });
          await openMenu.focus();
          await openMenu.press("Enter");
          await expect(openMenu).toHaveAttribute("aria-expanded", "true");
        } else await expect(openMenu).toBeHidden();
        await expect(sidebar).toBeVisible();
        const more = place("More");
        if ((await more.getAttribute("aria-expanded")) !== "true") {
          await more.focus();
          await more.press("Enter");
        }
        const button = place(name);
        await expect(button).toBeInViewport({ ratio: 1 });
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
        if (!phone) await expect(settingsButton).toBeInViewport({ ratio: 1 });
      }
      if (phone) {
        // The closed menu leaves the whole width to the page.
        await expect(sidebar).toBeHidden();
        const shell = (await page.locator(".main-shell").boundingBox())!;
        expect(shell.width).toBeGreaterThanOrEqual(width - 1);
        await openMenu.click();
        await expect(settingsButton).toBeInViewport({ ratio: 1 });
        await sidebar.evaluate((element) =>
          Promise.all(element.getAnimations().map((a) => a.finished)),
        );
        // Nothing in the open menu is cut off, and it stays inside the window.
        const layout = await sidebar.evaluate((element) => {
          const drawer = element.getBoundingClientRect();
          const nav = element.querySelector("nav")!.getBoundingClientRect();
          const footer = element
            .querySelector(".sidebar-footer")!
            .getBoundingClientRect();
          return {
            left: drawer.left,
            right: drawer.right,
            overflow: element.scrollWidth - element.clientWidth,
            navBottom: nav.bottom,
            footerTop: footer.top,
            footerBottom: footer.bottom,
          };
        });
        expect(layout.left).toBeGreaterThanOrEqual(0);
        expect(layout.right).toBeLessThanOrEqual(width);
        expect(layout.overflow).toBeLessThanOrEqual(0);
        expect(layout.footerTop).toBeGreaterThanOrEqual(layout.navBottom);
        expect(layout.footerBottom).toBeLessThanOrEqual(844);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width + 1);
        // The strip beside the menu closes it again.
        await page.locator(".sidebar-backdrop").click({
          position: { x: language === "ar" ? 5 : width - 5, y: 400 },
        });
        await expect(sidebar).toBeHidden();
      }
    }
    await page.setViewportSize({ width: 320, height: 700 });
    await openMenu.click();
    await settingsButton.click();
    const settings = page.locator(".settings-modal");
    await expect(settings).toBeVisible();
    await settings
      .getByRole("button", { name: labels["Performance"], exact: true })
      .click();
    await settings.evaluate((el) =>
      Promise.all(
        el.getAnimations({ subtree: true }).map((item) => item.finished),
      ),
    );
    expect(
      await settings.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    await expect(settings.getByRole("radio")).toHaveCount(3);
    for (const level of await settings.locator(".resource-level").all()) {
      await level.scrollIntoViewIfNeeded();
      await expect(level).toBeInViewport({ ratio: 1 });
      expect(
        await level.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
    }
    expect(errors).toEqual([]);
  });
