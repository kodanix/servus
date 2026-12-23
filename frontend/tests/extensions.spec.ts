import { goTo } from "./nav-helpers";
import { chatResponse } from "./chat-helpers";
import { chooseOption } from "./select-helper";
import { test, expect, venvPython, type Page } from "./fixtures";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";

/** One skill or connection in the list. */
const rowOf = (page: Page, name: string) =>
  page.getByRole("listitem").filter({
    has: page.getByRole("switch", { name: `Use ${name}`, exact: true }),
  });

test.beforeEach(async ({ page }) => {
  const system = await (await page.request.get("/api/system")).json();
  execFileSync(
    venvPython,
    [
      "-c",
      "import sys; from pathlib import Path; from servus.infrastructure.persistence.store import Store; from servus.core.config import Settings; s=Store(Settings(data_dir=Path(sys.argv[1]),projects_dir=Path(sys.argv[2]))); s.put('text_model',{'id':'extension-fixture','name':'Extension model fixture','path':'fixture','family':'qwen3','license':'MIT','size_bytes':100}); s.close()",
      system.data_dir,
      system.projects_dir,
    ],
    { windowsHide: true },
  );
});

test("skill editor assigns one model and persists readable instructions", async ({
  page,
}) => {
  await page.goto("/");
  await goTo(page, "Add-ons");
  await page.getByRole("button", { name: "New skill", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New skill", exact: true });
  await dialog.getByLabel("Name", { exact: true }).fill("Writing helper test");
  await dialog
    .getByLabel("What should Servus do?")
    .fill("# Writing\nUse clear, short sentences.");
  // A new skill works right after saving: it is on, for every chat model.
  await expect(
    dialog.getByRole("switch", { name: "Use this skill" }),
  ).toBeChecked();
  await dialog.getByText("More options", { exact: true }).click();
  await dialog
    .getByLabel("Short description", { exact: true })
    .fill("Clear local instructions");
  const models = dialog.getByRole("group", { name: "Models that use it" });
  await expect(
    models.getByRole("checkbox", { name: /Extension model fixture/ }),
  ).toBeChecked();
  for (const other of await models
    .locator("label")
    .filter({ hasNotText: "Extension model fixture" })
    .getByRole("checkbox")
    .all())
    await other.uncheck();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const row = rowOf(page, "Writing helper test");
  await expect(row).toContainText("Clear local instructions");
  await expect(row.getByRole("switch")).toBeChecked();
  await row.getByRole("button", { name: /^Writing helper test/ }).click();
  await expect(page.getByLabel("What should Servus do?")).toHaveValue(
    "# Writing\nUse clear, short sentences.",
  );
  const data = await (await page.request.get("/api/extensions")).json();
  const skill = data.skills.find(
    (s: { name: string }) => s.name === "Writing helper test",
  );
  expect(skill.model_ids).toEqual(["extension-fixture"]);
  expect(skill.path).toMatch(/SKILL.md$/);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("skills show setup status, open an explicitly selected trial chat and disclose included instructions", async ({
  page,
}) => {
  const headers = { "X-Servus-Client": "1" };
  const skill = await (
    await page.request.post("/api/extensions/skills", {
      headers,
      data: {
        name: "Trial helper",
        content: "Use short sentences.",
        group: "Getting started",
        enabled: true,
      },
    })
  ).json();
  await page.goto("/");
  await goTo(page, "Add-ons");
  const row = rowOf(page, "Trial helper");
  const options = row.getByRole("button", { name: "Options for Trial helper" });
  const trial = page.getByRole("menuitem", { name: "Try it in a chat" });
  await expect(row).toContainText("Choose a chat model that uses it.");
  await options.click();
  await expect(
    page.getByRole("menuitem", { name: "Change", exact: true }),
  ).toBeVisible();
  await expect(trial).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Change", exact: true }).click();
  await page.getByText("More options", { exact: true }).click();
  await page.getByRole("checkbox", { name: /Extension model fixture/ }).check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(row).toContainText("Used in new answers.");
  await options.click();
  await trial.click();
  await expect(
    page.getByRole("combobox", { name: "Model for skill trial" }),
  ).toContainText("Extension model fixture");
  await page.getByRole("button", { name: "Open chat", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Try Trial helper" }),
  ).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Rename conversation", exact: true }),
  ).toHaveText("Try Trial helper");
  const chats = await (await page.request.get("/api/text/chats")).json();
  const chat = chats.find(
    (item: { title: string }) => item.title === "Try Trial helper",
  );
  expect(chat.skill_ids).toEqual([skill.id]);
  expect(chat.assistant_enabled).toBe(false);
  const full = await (
    await page.request.get(`/api/text/chats/${chat.id}`)
  ).json();
  expect(full.messages).toEqual([]);
  await page.route(`**/api/text/chats/${chat.id}{,/updates*}`, (route) =>
    route.fulfill({
      json: chatResponse(route.request().url(), {
        ...full,
        messages: [
          {
            id: "skill-evidence",
            role: "assistant",
            content: "A loop repeats an action.",
            status: "completed",
            model_name: "Extension model fixture",
            skills: [
              { id: skill.id, name: skill.name, sha256: "a".repeat(64) },
            ],
          },
        ],
      }),
    }),
  );
  await page.reload();
  await page.getByText("1 skill included", { exact: true }).click();
  await expect(
    page.getByText("Instructions supplied for this reply: Trial helper.", {
      exact: true,
    }),
  ).toBeVisible();
});

for (const theme of ["dark", "light"]) {
  test(`${theme} extensions and skill configuration are readable and fit small screens`, async ({
    page,
  }) => {
    await page.addInitScript(
      (value) => localStorage.setItem("servus.theme", value),
      theme,
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await goTo(page, "Add-ons");
    await expect(rowOf(page, "Servus guide")).toBeVisible();
    expect(
      (
        await new AxeBuilder({ page })
          .include(".extensions-page")
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: `../artifacts/extensions-refresh-${theme}.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "New skill", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New skill", exact: true });
    await dialog.getByLabel("Name", { exact: true }).fill("My helper");
    expect(
      (
        await new AxeBuilder({ page })
          .include(".modal")
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: `../artifacts/skill-editor-${theme}.png`,
      fullPage: true,
    });
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      expect(
        await dialog.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
    }
  });
}

test("MCP configuration discovers a real local server and allows selected tools", async ({
  page,
}) => {
  const system = await (await page.request.get("/api/system")).json();
  const server = path.join(system.data_dir, "browser-mcp.py");
  writeFileSync(
    server,
    [
      "import anyio",
      "from mcp import types",
      "from mcp.server import Server",
      "from mcp.server.stdio import stdio_server",
      "async def listing(ctx, params):",
      "    return types.ListToolsResult(tools=[types.Tool(name='echo',description='Echo test text',input_schema={'type':'object'},annotations=types.ToolAnnotations(read_only_hint=True))])",
      "s=Server('Browser fixture',on_list_tools=listing)",
      "async def main():",
      "    async with stdio_server() as streams:",
      "        await s.run(*streams,s.create_initialization_options())",
      "anyio.run(main)",
    ].join("\n"),
  );
  await page.goto("/");
  await goTo(page, "Add-ons");
  await page.getByRole("tab", { name: "Connections", exact: true }).click();
  await page
    .getByRole("button", { name: "New connection", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Name", { exact: true })
    .fill("Local browser fixture");
  await chooseOption(
    dialog.getByLabel("How to reach it", { exact: true }),
    "stdio",
  );
  await dialog.getByLabel("MCP executable").fill(venvPython);
  await dialog.getByLabel("MCP command arguments").fill(server);
  await dialog.getByText("More options", { exact: true }).click();
  await expect(
    dialog.getByRole("checkbox", { name: /Extension model fixture/ }),
  ).toBeChecked();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Look what it can do", exact: true }),
  ).toBeEnabled();
  await dialog
    .getByRole("button", { name: "Look what it can do", exact: true })
    .click();
  await dialog
    .locator(".external-tools summary")
    .filter({ hasText: "echo" })
    .click({ timeout: 15000 });
  // Nothing is allowed until a person says so.
  const allow = dialog.getByLabel("Allow", { exact: true });
  await expect(allow).not.toBeChecked();
  await allow.check();
  await expect(
    dialog.getByRole("switch", { name: "Use this connection" }),
  ).toBeChecked();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(async () => {
      const d = await (await page.request.get("/api/extensions")).json();
      return d.connections.find(
        (c: { name: string }) => c.name === "Local browser fixture",
      )?.allowed_tools;
    })
    .toEqual(["echo"]);
  await dialog.getByText("Technical details", { exact: true }).click();
  await expect(dialog.locator(".readable-config pre")).toContainText(
    '"transport": "stdio"',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(rowOf(page, "Local browser fixture")).toContainText(
    "Used in new answers.",
  );
});
