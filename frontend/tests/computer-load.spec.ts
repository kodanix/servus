import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "./fixtures";

async function fixture(page: Page) {
  let load = 20;
  let appLoad: number | null = null;
  let fail = false;
  await page.route("**/api/insights/live", (route) =>
    route.fulfill(
      fail
        ? { status: 503, json: { detail: "Offline" } }
        : {
            json: {
              timestamp: Date.now() / 1000,
              cpu_percent: 12,
              ram_total: 10000000000,
              ram_used: 100000000,
              ram_available: 10000000000 * (1 - load / 100),
              process_ram: 100000000,
              app: {
                scope: "backend",
                cpu_percent: appLoad ?? load / 2,
                ram_bytes: 1000000000,
                gpu_memory_bytes: null,
                read_bytes_per_second: 1024,
                write_bytes_per_second: 512,
                process_count: 3,
                partial: false,
              },
              disk_total: 100000000000,
              disk_free: 50000000000,
              gpu: {
                name: "Fixture GPU",
                percent: null,
                total_bytes: 0,
                used_bytes: 0,
                backend: "cpu",
              },
            },
          },
    ),
  );
  await page.addInitScript(() =>
    localStorage.setItem("servus.page", "projects"),
  );
  await page.goto("/");
  return {
    load: (value: number) => {
      load = value;
    },
    appLoad: (value: number) => {
      appLoad = value;
    },
    fail: () => {
      fail = true;
    },
  };
}

test("load ring follows the busiest resource, thresholds, unavailable readings and keyboard details", async ({
  page,
}) => {
  const state = await fixture(page);
  const ring = page.getByRole("button", { name: /^Computer load:/ });
  const appRing = page.getByRole("button", { name: /^Servus resources:/ });
  for (const [value, tone] of [
    [20, "good"],
    [50, "moderate"],
    [75, "high"],
    [90, "critical"],
  ] as const) {
    state.load(value);
    state.appLoad(value);
    await expect(ring).toHaveAttribute("data-level", tone);
    await expect(appRing).toHaveAttribute("data-level", tone);
    await expect(ring).toContainText(`${value}%`);
  }
  await ring.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Computer load" });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("meter", { name: "RAM usage", exact: true }),
  ).toHaveAttribute("aria-valuenow", "90");
  await expect(
    dialog
      .locator(".load-reading")
      .filter({ has: page.getByText("GPU", { exact: true }) }),
  ).toContainText("Unavailable");
  await expect(dialog.locator(".load-legend")).toContainText(
    "Very high · 90–100%",
  );
  await expect(dialog.locator(".load-legend")).not.toContainText("Black");
  await page.keyboard.press("Escape");
  await expect(ring).toBeFocused();
  state.fail();
  await expect(ring).toHaveAttribute("data-level", "unknown");
  await expect(appRing).toHaveAttribute("data-level", "unknown");
  await expect(ring).toContainText("—");
});

test("load ring is readable in both themes, narrow layouts and reduced motion", async ({
  page,
}) => {
  const state = await fixture(page);
  state.load(98);
  state.appLoad(98);
  const ring = page.getByRole("button", { name: /^Computer load:/ });
  const appRing = page.getByRole("button", { name: /^Servus resources:/ });
  await expect(ring).toHaveAttribute("data-level", "critical");
  await expect(appRing).toHaveAttribute("data-level", "critical");
  for (const counter of [ring, appRing]) {
    await expect
      .poll(
        () =>
          counter
            .locator(".load-outline")
            .evaluate((el) => Number(getComputedStyle(el).opacity)),
        { timeout: 10000 },
      )
      .toBeGreaterThan(0.02);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const counter of [ring, appRing]) {
    expect(
      await counter
        .locator(".load-outline")
        .evaluate((el) => el.getAnimations().length),
    ).toBe(0);
  }
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await ring.click();
    await page
      .getByRole("dialog", { name: "Computer load" })
      .evaluate(async (el) => {
        await Promise.allSettled(
          el
            .getAnimations({ subtree: true })
            .map((animation) => animation.finished),
        );
      });
    const results = await new AxeBuilder({ page })
      .include(".computer-load")
      .include(".modal")
      .withRules([
        "color-contrast",
        "aria-valid-attr-value",
        "aria-required-attr",
        "button-name",
      ])
      .analyze();
    expect(results.violations).toEqual([]);
    const palette = await page.locator(".modal").evaluate((dialog) => {
      const luminance = (color: string) => {
        const values = color
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number)
          .map((value) => {
            const channel = value / 255;
            return channel <= 0.04045
              ? channel / 12.92
              : ((channel + 0.055) / 1.055) ** 2.4;
          });
        return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
      };
      const contrast = (a: string, b: string) => {
        const values = [luminance(a), luminance(b)].sort((a, b) => b - a);
        return (values[0] + 0.05) / (values[1] + 0.05);
      };
      const surface = getComputedStyle(dialog).backgroundColor;
      const track = getComputedStyle(
        document.querySelector(".load-track")!,
      ).stroke;
      return [...dialog.querySelectorAll(".load-legend i")].map((swatch) => {
        const color = getComputedStyle(swatch).backgroundColor;
        return {
          color,
          surface: contrast(color, surface),
          track: contrast(color, track),
        };
      });
    });
    expect(new Set(palette.map((item) => item.color)).size).toBe(4);
    for (const item of palette) {
      expect(item.surface).toBeGreaterThanOrEqual(3);
      expect(item.track).toBeGreaterThanOrEqual(3);
    }
    await page.screenshot({ path: `../artifacts/computer-load-${theme}.png` });
    await page.keyboard.press("Escape");
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await ring
      .locator(".load-value")
      .evaluate((el) => getComputedStyle(el).transitionDuration),
  ).toBe("0s");
  for (const width of [1440, 800, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(ring).toBeInViewport();
    await expect(
      page.getByRole("button", { name: /^Servus resources:/ }),
    ).toBeInViewport();
    const box = await ring.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.screenshot({ path: "../artifacts/computer-load-mobile.png" });
});

test("application counter measures Servus separately and explains its scope", async ({
  page,
}) => {
  const state = await fixture(page);
  const appRing = page.getByRole("button", { name: /^Servus resources:/ });
  const pcRing = page.getByRole("button", { name: /^Computer load:/ });
  await expect(appRing).toContainText("10%");
  expect((await appRing.boundingBox())!.y).toBeLessThan(
    (await pcRing.boundingBox())!.y,
  );
  state.load(80);
  await expect(appRing).toContainText("40%");
  await expect(pcRing).toContainText("80%");
  await appRing.click();
  const dialog = page.getByRole("dialog", { name: "Servus resources" });
  await expect(dialog).toContainText("Your web browser is not included");
  await expect(dialog).toContainText("3 processes");
  await expect(
    dialog.getByRole("meter", { name: "CPU usage", exact: true }),
  ).toHaveAttribute("aria-valuenow", "40");
});
