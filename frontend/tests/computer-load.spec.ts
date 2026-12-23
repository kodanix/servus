import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "./fixtures";

async function fixture(page: Page) {
  let load = 20;
  let graphics = 0;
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
                cpu_percent: load / 2,
                ram_bytes: 1000000000,
                gpu_memory_bytes: null,
                read_bytes_per_second: 1024,
                write_bytes_per_second: 512,
                process_count: 3,
                partial: false,
              },
              disk_total: 100000000000,
              disk_free: 20000000000,
              gpu: {
                name: "Fixture GPU",
                percent: null,
                total_bytes: graphics,
                used_bytes: graphics / 4,
                backend: graphics ? "cuda" : "cpu",
              },
            },
          },
    ),
  );
  await page.addInitScript(() =>
    localStorage.setItem("servus.page", "insights"),
  );
  await page.goto("/");
  return {
    load: (value: number) => {
      load = value;
    },
    graphics: (total: number) => {
      graphics = total;
    },
    fail: () => {
      fail = true;
    },
  };
}

const computer = (page: Page) =>
  page.getByRole("region", { name: "This computer now" });
const tile = (page: Page, name: string) =>
  computer(page)
    .locator(".meter")
    .filter({ has: page.getByText(name, { exact: true }) });

test("computer meters follow each reading, its thresholds and missing readings", async ({
  page,
}) => {
  const state = await fixture(page);
  const memory = tile(page, "Working memory");
  for (const [value, tone] of [
    [20, "fine"],
    [74, "fine"],
    [75, "busy"],
    [90, "full"],
  ] as const) {
    state.load(value);
    await expect(memory).toContainText(`${value}%`);
    await expect(memory.locator(".ring")).toHaveAttribute("data-tone", tone);
    await expect(
      memory.getByRole("meter", { name: "Working memory", exact: true }),
    ).toHaveAttribute("aria-valuenow", String(value));
  }
  await expect(tile(page, "Processor")).toContainText("12%");
  await expect(tile(page, "Processor").locator(".ring")).toHaveAttribute(
    "data-tone",
    "fine",
  );
  await expect(tile(page, "Disk space")).toContainText("80%");
  await expect(tile(page, "Disk space").locator(".ring")).toHaveAttribute(
    "data-tone",
    "busy",
  );
  // A computer without graphics memory has no meter for it.
  await expect(tile(page, "Graphics memory")).toHaveCount(0);
  state.graphics(8000000000);
  await expect(tile(page, "Graphics memory")).toContainText("25%");
  state.fail();
  await expect(memory.locator(".ring")).toHaveAttribute("data-tone", "off");
  await expect(memory).toContainText("No reading right now");
  await expect(memory).not.toContainText("90%");
  await expect(computer(page).getByRole("meter")).toHaveCount(0);
});

test("computer meters are readable in both themes, narrow layouts and reduced motion", async ({
  page,
}) => {
  const state = await fixture(page);
  state.load(98);
  const memory = tile(page, "Working memory");
  await expect(memory.locator(".ring")).toHaveAttribute("data-tone", "full");
  await expect(tile(page, "Processor").locator(".ring")).toHaveAttribute(
    "data-tone",
    "fine",
  );
  await expect(tile(page, "Disk space").locator(".ring")).toHaveAttribute(
    "data-tone",
    "busy",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await memory
      .locator(".ring-value")
      .evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration)),
  ).toBeLessThan(0.01);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    const results = await new AxeBuilder({ page })
      .include(".meters")
      .withRules([
        "color-contrast",
        "aria-valid-attr-value",
        "aria-required-attr",
        "aria-meter-name",
      ])
      .analyze();
    expect(results.violations).toEqual([]);
    const palette = await computer(page).evaluate((section) => {
      const canvas = document.createElement("canvas").getContext("2d", {
        willReadFrequently: true,
      })!;
      const luminance = (color: string) => {
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
        const values = [...canvas.getImageData(0, 0, 1, 1).data]
          .slice(0, 3)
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
      return [...section.querySelectorAll(".meter")].map((meter) => {
        const [track, value] = [...meter.querySelectorAll("circle")].map(
          (circle) => getComputedStyle(circle).stroke,
        );
        return {
          color: value,
          surface: contrast(value, getComputedStyle(meter).backgroundColor),
          track: contrast(value, track),
        };
      });
    });
    expect(new Set(palette.map((item) => item.color)).size).toBe(3);
    for (const item of palette) {
      expect(item.surface, theme).toBeGreaterThanOrEqual(3);
      expect(item.track, theme).toBeGreaterThanOrEqual(3);
    }
    await page.screenshot({ path: `../artifacts/computer-load-${theme}.png` });
  }
  for (const width of [1440, 800, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const name of ["Processor", "Working memory", "Disk space"]) {
      const meter = tile(page, name);
      await meter.scrollIntoViewIfNeeded();
      await expect(meter).toBeInViewport();
      const box = await meter.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.screenshot({ path: "../artifacts/computer-load-mobile.png" });
});

test("the menu always shows what Servus and the whole computer use", async ({
  page,
}) => {
  const state = await fixture(page);
  const servus = page.getByRole("button", {
    name: /^How much of your computer Servus uses/,
  });
  const whole = page.getByRole("button", {
    name: /^How busy your whole computer is/,
  });
  // The fullest part counts: half of 20% processor and 1 of 10 GB are both 10%.
  await expect(servus).toContainText("10%");
  await expect(whole).toContainText("20%");
  await expect(whole).toHaveAccessibleName(/20%, Working memory$/);
  // Servus uses 45% of the processor here while the slightly older reading for the whole
  // computer says 12%: the computer is never shown as less busy than Servus alone.
  state.load(90);
  await expect(whole).toHaveAccessibleName(/90%, Working memory$/);
  await expect(whole.locator(".ring")).toHaveAttribute("data-tone", "full");
  await expect(servus).toHaveAccessibleName(/45%, Processor$/);

  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await whole.click();
  await expect(computer(page)).toBeVisible();

  state.fail();
  await expect(whole).toHaveAccessibleName(/No reading right now$/);
  await expect(whole).not.toContainText("90%");

  // Both stay complete in a short window and in the phone menu.
  for (const [width, height] of [
    [1440, 600],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height });
    const menu = page.getByRole("button", { name: "Open menu", exact: true });
    if (await menu.isVisible()) await menu.click();
    await expect(servus).toBeInViewport({ ratio: 1 });
    await expect(whole).toBeInViewport({ ratio: 1 });
  }
});
