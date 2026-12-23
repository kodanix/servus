import { test, expect, type Page } from "./fixtures";
import AxeBuilder from "@axe-core/playwright";

async function mockDesktop(page: Page) {
  await page.addInitScript(() => {
    window.servusDesktop = {
      status: async () => ({
        version: "0.19.0",
        ready: true,
        startupError: null,
        dataDirectory: "C:/Servus",
        update: {
          phase: "idle",
          automatic: true,
          progress: 0,
          message: "Ready",
        },
      }),
      checkUpdates: async () => window.servusDesktop!.status(),
      installUpdate: async () => window.servusDesktop!.status(),
      automaticUpdates: async () => window.servusDesktop!.status(),
      openData: async () => {},
      openLogs: async () => {},
      onStatus: () => () => {},
    };
  });
}

test("desktop setup handles failure, retry and a checked first conversation", async ({
  page,
}) => {
  await mockDesktop(page);
  const model = {
    name: "Qwen starter",
    repo: "Qwen/fixture",
    size_bytes: 1024 ** 3,
  };
  const state = {
    needs_setup: true,
    completed: false,
    model_id: null as string | null,
    recommended: model,
    smaller: model,
    free_bytes: 20 * 1024 ** 3,
    data_dir: "C:/Servus/data",
    job: null as {
      id: string;
      status: string;
      message: string;
      progress: number;
    } | null,
  };
  let attempts = 0;
  await page.route("**/api/onboarding", (route) =>
    route.fulfill({ json: state }),
  );
  await page.route("**/api/onboarding/start", async (route) => {
    attempts++;
    state.job = {
      id: "setup-fixture",
      status: attempts === 1 ? "failed" : "running",
      message:
        attempts === 1
          ? "Connection interrupted. Retry setup."
          : "Downloading your model",
      progress: 25,
    };
    await route.fulfill({ status: 202, json: state.job });
  });
  await page.route("**/api/onboarding/complete", (route) =>
    route.fulfill({ json: { completed: true } }),
  );
  await page.setViewportSize({ width: 720, height: 540 });
  await page.goto("/");
  const welcome = page.getByRole("dialog", { name: "Hello! I’m Servus." });
  await welcome.getByRole("button", { name: "Download and start" }).click();
  await expect(welcome.getByRole("alert")).toHaveText(
    "Connection interrupted. Retry setup.",
  );
  await welcome.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(
    welcome.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeVisible();
  await expect(
    welcome.getByRole("progressbar", { name: "Getting ready" }),
  ).toHaveAttribute("value", "25");
  state.completed = true;
  state.model_id = "desktop-fixture";
  state.job = {
    id: "setup-fixture",
    status: "completed",
    message: "Done",
    progress: 100,
  };
  const ready = page.getByRole("dialog", { name: "All set!" });
  await expect(ready).toBeVisible();
  expect(await ready.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.route("**/api/text/chats", async (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON().model_id).toBe("desktop-fixture");
      await route.fulfill({
        status: 201,
        json: { id: "desktop-conversation" },
      });
    } else await route.continue();
  });
  await ready.getByRole("button", { name: "Start chatting" }).click();
  await expect(ready).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("servus.chat"))).toBe(
    "desktop-conversation",
  );
});

for (const theme of ["dark", "light"]) {
  test(`${theme} welcome recovers from an unavailable setup API and fits small screens`, async ({
    page,
  }) => {
    await mockDesktop(page);
    await page.addInitScript(
      (value) => localStorage.setItem("servus.theme", value),
      theme,
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    let unavailable = true;
    await page.route("**/api/onboarding", (route) =>
      route.fulfill(
        unavailable
          ? { status: 503, json: { detail: "Service unavailable" } }
          : {
              json: {
                needs_setup: true,
                completed: false,
                model_id: null,
                recommended: {
                  name: "Qwen starter",
                  repo: "Qwen/recommended",
                  size_bytes: 3 * 1024 ** 3,
                },
                smaller: {
                  name: "Qwen compact",
                  repo: "Qwen/smaller",
                  size_bytes: 1024 ** 3,
                },
                free_bytes: 20 * 1024 ** 3,
                data_dir: "C:/Servus/data",
                job: null,
              },
            },
      ),
    );
    let downloads = 0;
    await page.route("**/api/onboarding/start", (route) => {
      downloads++;
      return route.fulfill({
        status: 500,
        json: { detail: "Unexpected download" },
      });
    });
    await page.goto("/");
    const loading = page.getByRole("dialog", { name: "Welcome to Servus" });
    await expect(loading.getByRole("alert")).toContainText(
      "Setup could not be loaded",
    );
    unavailable = false;
    await loading
      .getByRole("button", { name: "Try again", exact: true })
      .click();
    const welcome = page.getByRole("dialog", { name: "Hello! I’m Servus." });
    await expect(
      welcome.getByRole("button", { name: "Download and start" }),
    ).toBeEnabled();
    const choices = welcome.getByRole("radiogroup", { name: "Choose a model" });
    await expect(
      choices.getByRole("radio", {
        name: /Best for this computer.*Qwen starter/,
      }),
    ).toBeChecked();
    const small = choices.getByRole("radio", {
      name: /Small and quick.*Qwen compact/,
    });
    await small.check();
    await expect(small).toBeChecked();
    expect(
      (
        await new AxeBuilder({ page })
          .include(".modal")
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: `../artifacts/welcome-refresh-${theme}.png`,
      fullPage: true,
    });
    for (const width of [320, 390, 720]) {
      await page.setViewportSize({ width, height: 540 });
      expect(
        await welcome.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      await welcome
        .getByRole("button", { name: "Download and start" })
        .scrollIntoViewIfNeeded();
      await expect(
        welcome.getByRole("button", { name: "Download and start" }),
      ).toBeInViewport();
    }
    expect(downloads).toBe(0);
  });
}
