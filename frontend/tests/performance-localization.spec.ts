import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";

test("idle chat uses push updates and responds to changes made elsewhere", async ({
  page,
  request,
}) => {
  const created = await request.post("/api/text/chats", {
    headers: { "X-Servus-Client": "1" },
    data: { title: "Push test conversation" },
  });
  const chat = await created.json();
  await page.addInitScript((id) => {
    localStorage.setItem("servus.page", "text");
    localStorage.setItem("servus.chat", id);
  }, chat.id);
  const requests: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/text/chats")) requests.push(req.url());
  });
  await page.goto("/");
  await expect(page.locator(".chat-header-title")).toContainText(
    "Push test conversation",
  );
  await page.waitForTimeout(700);
  const before = requests.length;
  await page.waitForTimeout(2300);
  expect(requests.length).toBe(before);
  const updated = await request.patch(`/api/text/chats/${chat.id}`, {
    headers: { "X-Servus-Client": "1" },
    data: { title: "Renamed from another window" },
  });
  expect(updated.ok()).toBeTruthy();
  await expect(page.locator(".chat-header-title")).toContainText(
    "Renamed from another window",
  );
  expect(
    requests.slice(before).filter((url) => url.includes("/updates")).length,
  ).toBeGreaterThan(0);
});

test("large libraries can search and load another page", async ({
  page,
  request,
}) => {
  for (let start = 0; start < 44; start += 4)
    await Promise.all(
      Array.from({ length: 4 }, (_, index) =>
        request.post("/api/text/chats", {
          headers: { "X-Servus-Client": "1" },
          data: { title: `Pagination fixture ${start + index}` },
        }),
      ),
    );
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Search chats" })
    .fill("Pagination fixture");
  await expect(page.locator(".chat-list-item")).toHaveCount(40);
  await page.getByRole("button", { name: "Load more conversations" }).click();
  await expect(page.locator(".chat-list-item")).toHaveCount(44);
  await page
    .getByRole("textbox", { name: "Search chats" })
    .fill("Pagination fixture 43");
  await expect(page.locator(".chat-list-item")).toHaveCount(1);
});

test("settings language selection persists and preserves unsent draft", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("My unchanged English draft — Magyar szöveg");
  await page.locator(".app-settings-button").click();
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  await dialog.getByRole("combobox", { name: "Application language" }).click();
  const languageSearch = page.getByRole("combobox", {
    name: "Search languages",
  });
  await languageSearch.fill("Hungarian");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.getByRole("option", { name: "Magyar", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "hu");
  await expect(
    page.getByRole("textbox", { name: "Üzenet", exact: true }),
  ).toHaveValue("My unchanged English draft — Magyar szöveg");
  await page.locator(".app-settings-button").click();
  await expect(
    page.getByRole("dialog", { name: "Beállítások", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".settings-search")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Megjelenés" })).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Mikrofon engedélyezése" }),
  ).toBeVisible();
});

for (const locale of [
  "en",
  "zh",
  "hi",
  "es",
  "fr",
  "ar",
  "bn",
  "pt",
  "ru",
  "ur",
  "hu",
]) {
  test(`localized settings render in ${locale} without overflow`, async ({
    page,
  }) => {
    await page.addInitScript((code) => {
      localStorage.setItem("servus.language", code);
      localStorage.setItem("servus.page", "text");
    }, locale);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.locator("html")).toHaveAttribute(
      "dir",
      ["ar", "ur"].includes(locale) ? "rtl" : "ltr",
    );
    await page.locator(".app-settings-button").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const overflowing = await page
      .getByRole("dialog")
      .evaluate((node) => node.scrollWidth > node.clientWidth + 1);
    expect(overflowing).toBe(false);
    await expect(
      page.locator(".app-settings-content .servus-select").first(),
    ).toBeInViewport();
    if (["hu", "ar", "en"].includes(locale)) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const audit = await new AxeBuilder({ page })
        .include(".modal")
        .withRules([
          "button-name",
          "label",
          "aria-valid-attr-value",
          "color-contrast",
        ])
        .analyze();
      expect(audit.violations).toEqual([]);
      await page.screenshot({
        path: `../artifacts/localization-${locale}.png`,
      });
    }
  });
}
