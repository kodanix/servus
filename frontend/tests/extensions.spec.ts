import { chatResponse } from "./chat-helpers";
import { chooseOption } from "./select-helper";
import { test, expect } from "./fixtures";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";

test.beforeEach(async ({ page }) => {
  const system = await (await page.request.get("/api/system")).json();
  execFileSync(
    path.resolve("../.venv/Scripts/python.exe"),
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
  await page.getByRole("button", { name: "Extensions", exact: true }).click();
  await page.getByRole("button", { name: "New skill", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New skill", exact: true });
  await dialog.getByLabel("Name", { exact: true }).fill("Writing helper test");
  await dialog
    .getByLabel("Description", { exact: true })
    .fill("Clear local instructions");
  await dialog
    .getByLabel("Skill instructions")
    .fill("# Writing\nUse clear, short sentences.");
  await dialog
    .getByRole("checkbox", { name: /Extension model fixture/ })
    .check();
  await dialog.getByLabel("Enable this skill for assigned models").check();
  await dialog.getByRole("button", { name: "Save skill", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await chooseOption(
    page.getByLabel("Filter extensions by model"),
    "extension-fixture",
  );
  const card = page
    .locator(".extension-card")
    .filter({ hasText: "Writing helper test" });
  await expect(card).toContainText("Enabled");
  await card.getByRole("button", { name: "Read & configure" }).click();
  await expect(page.getByLabel("Skill instructions")).toHaveValue(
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
  await page.getByRole("button", { name: "Extensions", exact: true }).click();
  const card = page.getByRole("article", { name: "Trial helper", exact: true });
  await expect(card).toContainText("Needs a model");
  await expect(card.getByRole("button", { name: "Try in Chat" })).toHaveCount(
    0,
  );
  await card.getByRole("button", { name: "Read & configure" }).click();
  await page.getByRole("checkbox", { name: /Extension model fixture/ }).check();
  await page.getByRole("button", { name: "Save skill", exact: true }).click();
  await expect(card).toContainText("Ready for Chat");
  await card.getByRole("button", { name: "Try in Chat" }).click();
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
    await page.getByRole("button", { name: "Extensions", exact: true }).click();
    await expect(page.getByRole("article").first()).toBeVisible();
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
  await page.getByRole("button", { name: "Extensions", exact: true }).click();
  await page.getByRole("tab", { name: "MCP connections", exact: true }).click();
  await page
    .getByRole("button", { name: "Add MCP server", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Name", { exact: true })
    .fill("Local browser fixture");
  await chooseOption(dialog.getByLabel("Transport", { exact: true }), "stdio");
  await dialog
    .getByLabel("MCP executable")
    .fill(path.resolve("../.venv/Scripts/python.exe"));
  await dialog.getByLabel("MCP command arguments").fill(server);
  await dialog
    .getByRole("checkbox", { name: /Extension model fixture/ })
    .check();
  await dialog
    .getByRole("button", { name: "Save connection", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Discover tools", exact: true }),
  ).toBeEnabled();
  await dialog
    .getByRole("button", { name: "Discover tools", exact: true })
    .click();
  await dialog
    .locator(".external-tools summary")
    .filter({ hasText: "echo" })
    .click({ timeout: 15000 });
  await dialog.getByLabel("Allow this tool", { exact: true }).check();
  await dialog.getByLabel("Enable allowed tools for assigned models").check();
  await dialog
    .getByRole("button", { name: "Save connection", exact: true })
    .click();
  await expect
    .poll(async () => {
      const d = await (await page.request.get("/api/extensions")).json();
      return d.connections.find(
        (c: { name: string }) => c.name === "Local browser fixture",
      )?.allowed_tools;
    })
    .toEqual(["echo"]);
  await dialog
    .getByText("Human-readable configuration", { exact: true })
    .click();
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
  await expect(
    page
      .locator(".extension-card")
      .filter({ hasText: "Local browser fixture" }),
  ).toContainText("1 allowed tools");
});
