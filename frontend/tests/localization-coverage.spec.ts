import { readFileSync } from "node:fs";
import { test, expect, type Page } from "./fixtures";

const catalog = (language: string): Record<string, string> =>
  JSON.parse(
    readFileSync(
      new URL(`../src/shared/i18n/locales/${language}.json`, import.meta.url),
      "utf8",
    ),
  );
const english = catalog("en");
const codes = ["hu", "es", "fr", "pt", "zh", "hi", "ar", "bn", "ru", "ur"];

async function untranslated(page: Page, translations: Record<string, string>) {
  const candidates = Object.keys(english)
    .filter(
      (key) =>
        key.trim().length > 3 && translations[key]?.trim() !== key.trim(),
    )
    .map((key) => key.trim());
  return page.evaluate((keys) => {
    const known = new Set(keys),
      found = new Set<string>();
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (
        !parent ||
        parent.closest(
          "pre,code,textarea,input,script,style,.chat-message-content,.chat-list-item,.chat-rename-title",
        )
      )
        continue;
      if (!parent.getClientRects().length) continue;
      const value = node.textContent?.trim() || "";
      if (known.has(value)) found.add(value);
    }
    return [...found];
  }, candidates);
}

for (const language of codes)
  test(`main pages and project templates have no known English fallback in ${language}`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    const translations = catalog(language);
    const support =
      "Discoverable here; this task needs a runner that Servus does not yet provide.";
    // Custom collections from other tests are user text, not translation keys.
    await page.route("**/api/extensions", (route) =>
      route.fulfill({
        json: {
          skills: [
            {
              id: "servus-guide",
              source: "Bundled with Servus",
              name: "Servus guide",
              description:
                "Choose models, understand settings and get things done in Servus.",
              group: "Getting started",
              content: "# Guide",
              tags: [],
              enabled: false,
              model_ids: [],
            },
          ],
          connections: [],
          models: [],
          approvals: [],
          events: [],
        },
      }),
    );
    // Automations carry the name a person gave them, in whatever language that was.
    await page.route("**/api/automations", (route) =>
      route.fulfill({ json: [] }),
    );
    await page.route("**/api/projects", (route) =>
      route.fulfill({
        json: [
          {
            id: "translation-project",
            name: "My unchanged project",
            template_id: "text-to-image",
            folder: "C:/test/My unchanged project",
            image_count: 0,
            archived: false,
            created_at: "2026-11-21T10:00:00Z",
            updated_at: "2026-11-21T10:00:00Z",
            draft: {},
          },
        ],
      }),
    );
    await page.route("**/api/catalog", (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: "localization-fixture",
              repo: "publisher/Unchanged-Model",
              name: "Unchanged-Model",
              task: "text-generation",
              task_label: "Text & chat",
              tags: ["user-tag"],
              license: "MIT",
              languages: ["en"],
              revision: "abc123",
              refreshed_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              downloads: 100,
              likes: 2,
              parameters: 1000000000,
              download_bytes: null,
              weight_bytes: 500000000,
              repository_bytes: 500000000,
              size_kind: "Repository weight files (may include variants)",
              files: [
                {
                  name: "original-model.gguf",
                  bytes: 500000000,
                  selected: false,
                },
              ],
              gated: false,
              runner: null,
              family: null,
              support,
              formats: ["gguf"],
              source_url: "https://example.org/model",
              evaluations: [],
              fit: {
                status: "unknown",
                recommended: false,
                reason: "Runtime or selected download size is not verified.",
                estimated_bytes: null,
              },
            },
          ],
          tasks: {
            "text-generation": "Text & chat",
            "text-to-speech": "Text to speech",
            "automatic-speech-recognition": "Speech to text",
          },
          preferences: { auto_refresh: false },
          state: {},
          jobs: [],
        },
      }),
    );
    await page.addInitScript(
      (code) => localStorage.setItem("servus.language", code),
      language,
    );
    const failures: Record<string, string[]> = {};
    for (const section of [
      "text",
      "projects",
      "files",
      "tasks",
      "train",
      "automation",
      "models",
      "insights",
      "extensions",
    ]) {
      await page.goto("/");
      await page.evaluate(
        (value) => localStorage.setItem("servus.page", value),
        section,
      );
      await page.reload();
      await expect(page.locator("main").first()).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      await expect(page).toHaveTitle(
        translations["Servus — your local model workspace"],
      );
      await page.waitForTimeout(180);
      const leaks = await untranslated(page, translations);
      if (leaks.length) failures[section] = leaks;
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth + 1,
        ),
      ).toBe(false);
      if (section === "projects") {
        // The number itself is written the way each language writes it.
        for (const part of translations["{count} pictures"].split("{count}"))
          await expect(page.locator(".project-card-details")).toContainText(
            part.trim(),
          );
        await expect(page.locator("main")).toContainText(
          "My unchanged project",
        );
        await page
          .locator("main .tile")
          .filter({
            has: page.getByText(translations["New project"], { exact: true }),
          })
          .click();
        await expect(
          page.locator(".project-template-card").first(),
        ).toBeVisible();
        const leaks = await untranslated(page, translations);
        if (leaks.length) failures["project templates"] = leaks;
        await page
          .getByRole("dialog")
          .getByRole("button", { name: translations["Close dialog"] })
          .click();
      }
      if (section === "models") {
        await page
          .getByRole("tab", { name: translations["Find more"], exact: true })
          .click();
        await expect(page.locator(".catalog-filters").first()).toBeVisible();
        await expect(page.locator(".catalog-card .catalog-task")).toContainText(
          translations["Text & chat"],
        );
        const leaks = await untranslated(page, translations);
        if (leaks.length) failures["model database"] = leaks;
        await page
          .getByRole("button", { name: "Unchanged-Model", exact: true })
          .click();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toContainText(translations[support]);
        await expect(dialog).toContainText("publisher/Unchanged-Model");
        const detailLeaks = await untranslated(page, translations);
        if (detailLeaks.length) failures["model details"] = detailLeaks;
      }
      if (section === "insights") {
        for (const [tab, id] of [
          ["Storage", "storage"],
          ["Speed test", "speed"],
          ["History", "history"],
        ]) {
          await page
            .getByRole("tab", { name: translations[tab], exact: true })
            .click();
          await expect(page.locator(`#insights-panel-${id}`)).not.toBeEmpty();
          // The list of files arrives when the storage scan is done.
          if (id === "storage")
            await expect(
              page.locator(".insight-table tbody tr").first(),
            ).toBeVisible();
          const leaks = await untranslated(page, translations);
          if (leaks.length) failures[`performance: ${tab}`] = leaks;
        }
      }
      if (section === "extensions" && ["hu", "ar"].includes(language))
        await page.screenshot({
          path: `../artifacts/localization-2026-11-21/extensions-${language}.png`,
        });
      if (section === "extensions") {
        await expect(
          page
            .locator(".row-list")
            .getByText(translations["Servus guide"], { exact: true }),
        ).toBeVisible();
        await page
          .getByRole("tab", {
            name: translations["What Servus can do"],
            exact: true,
          })
          .click();
        await expect(page.locator('[data-tool="web_search"]')).toBeVisible();
        const leaks = await untranslated(page, translations);
        if (leaks.length) failures["chat tools"] = leaks;
      }
    }
    expect(failures).toEqual({});
  });
