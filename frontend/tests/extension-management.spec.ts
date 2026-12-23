import { goTo } from "./nav-helpers";
import { test, expect, type Page } from "./fixtures";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";

const headers = { "X-Servus-Client": "1" };

/** One skill or connection in the list. */
const rowOf = (page: Page, name: string) =>
  page.getByRole("listitem").filter({
    has: page.getByRole("switch", { name: `Use ${name}`, exact: true }),
  });

async function choose(page: Page, name: string, action: string) {
  await rowOf(page, name)
    .getByRole("button", { name: `Options for ${name}`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

test("collections, tags, readable instructions, switches and confirmed skill deletion", async ({
  page,
}) => {
  const sourceSystem = await (await page.request.get("/api/system")).json();
  const source = path.join(sourceSystem.data_dir, "original-skill.md");
  writeFileSync(
    source,
    "---\nname: Collection helper\ngroup: Writing\ntags: [drafts]\n---\n# A readable guide\nUse **short sentences**.\n<script>window.bad = true</script>",
  );
  const item = await (
    await page.request.post("/api/extensions/import", {
      headers,
      data: { source, kind: "skill" },
    })
  ).json();
  const route = "/api/extensions/skills/" + item.id;
  // The list has a search box once it is long enough to need one.
  for (let index = 1; index <= 7; index++)
    await page.request.post("/api/extensions/skills", {
      headers,
      data: { name: `Filler skill ${index}`, content: "Be brief." },
    });
  await page.goto("/");
  await goTo(page, "Add-ons");
  const search = page.getByRole("textbox", { name: "Search add-ons" });
  const card = rowOf(page, "Collection helper");
  const filler = rowOf(page, "Filler skill 1");
  await expect(filler).toBeVisible();
  for (const words of ["drafts", "Writing"]) {
    await search.fill(words);
    await expect(filler).toHaveCount(0);
    await expect(card).toBeVisible();
  }
  const toggle = card.getByRole("switch");
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await page.reload();
  await expect(toggle).toBeChecked();
  await choose(page, "Collection helper", "Details");
  const details = page.getByRole("dialog", {
    name: "Collection helper",
    exact: true,
  });
  await expect(
    details.getByRole("heading", { name: "A readable guide" }),
  ).toBeVisible();
  await expect(
    details.locator("strong").filter({ hasText: "short sentences" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as { bad?: boolean }).bad),
  ).toBeUndefined();
  await expect(details).toContainText("No model yet");
  const download = page.waitForEvent("download");
  await details.getByRole("button", { name: "Export SKILL.md" }).click();
  const exported = await download;
  expect(exported.suggestedFilename()).toBe("SKILL.md");
  expect(readFileSync((await exported.path())!, "utf8")).toContain(
    "group: Writing",
  );
  await details.getByRole("button", { name: "Configure", exact: true }).click();
  const editor = page.getByRole("dialog", {
    name: "Change skill",
    exact: true,
  });
  await editor.getByText("More options", { exact: true }).click();
  await editor.getByLabel("Extension collection").fill("Research");
  await editor.getByLabel("Extension tags").fill("notes, clear");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor).toHaveCount(0);
  for (const words of ["notes", "Research"]) {
    await search.fill(words);
    await expect(filler).toHaveCount(0);
    await expect(card).toBeVisible();
  }
  await card.getByRole("switch").click();
  await expect(card.getByRole("switch")).not.toBeChecked();
  await choose(page, "Collection helper", "Delete");
  let deletion = page.getByRole("dialog", {
    name: "Delete this skill?",
    exact: true,
  });
  await expect(deletion).toContainText(item.path);
  await expect(
    deletion.getByRole("button", { name: "Delete permanently" }),
  ).toBeDisabled();
  await deletion.getByLabel("Confirm extension name").fill("wrong");
  await expect(
    deletion.getByRole("button", { name: "Delete permanently" }),
  ).toBeDisabled();
  await deletion.getByRole("button", { name: "Keep extension" }).click();
  await expect(card).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await choose(page, "Collection helper", "Delete");
  deletion = page.getByRole("dialog", {
    name: "Delete this skill?",
    exact: true,
  });
  await deletion.getByLabel("Confirm extension name").fill("Collection helper");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await deletion.getByRole("button", { name: "Delete permanently" }).click();
  await expect(card).toHaveCount(0);
  expect(existsSync(item.path)).toBe(false);
  expect(readFileSync(source, "utf8")).toContain("# A readable guide");
  expect((await page.request.get(route + "/document")).status()).toBe(400);
});

test("MCP connections expose readable details, keep configuration when off and can be deleted", async ({
  page,
}) => {
  const item = await (
    await page.request.post("/api/extensions/connections", {
      headers,
      data: {
        name: "Notes service",
        description: "Look up local notes.",
        group: "Research",
        tags: ["notes"],
        url: "http://127.0.0.1:9001/mcp/",
      },
    })
  ).json();
  await page.goto("/");
  await goTo(page, "Add-ons");
  await page.getByRole("tab", { name: "Connections", exact: true }).click();
  const card = rowOf(page, "Notes service");
  await card.getByRole("switch").click();
  await expect(card.getByRole("switch")).toBeChecked();
  await expect(card).toContainText("Choose a chat model that uses it.");
  await choose(page, "Notes service", "Details");
  const details = page.getByRole("dialog", {
    name: "Notes service",
    exact: true,
  });
  await expect(details).toContainText("http://127.0.0.1:9001/mcp/");
  await expect(
    details.getByRole("heading", { name: "What this server can do" }),
  ).toBeVisible();
  await details.getByRole("switch").click();
  await expect(details.getByRole("switch")).not.toBeChecked();
  const download = page.waitForEvent("download");
  await details.getByRole("button", { name: "Export mcp.json" }).click();
  const file = await download;
  const json = JSON.parse(readFileSync((await file.path())!, "utf8"));
  expect(json.url).toBe(item.url);
  expect(json.enabled).toBe(false);
  expect(json.group).toBe("Research");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await details.getByRole("button", { name: "Delete", exact: true }).click();
  const deletion = page.getByRole("dialog", {
    name: "Delete this connection?",
    exact: true,
  });
  await expect(deletion).toContainText(
    "independently installed server software",
  );
  await deletion.getByLabel("Confirm extension name").fill("Notes service");
  await deletion.getByRole("button", { name: "Delete permanently" }).click();
  await expect(card).toHaveCount(0);
  expect(existsSync(item.path)).toBe(false);
});
