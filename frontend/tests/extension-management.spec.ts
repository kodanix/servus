import { chooseOption } from "./select-helper";
import { test, expect } from "./fixtures";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";

const headers = { "X-Servus-Client": "1" };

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
  await page.goto("/");
  await page.getByRole("button", { name: "Extensions", exact: true }).click();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await chooseOption(
    page.getByLabel("Filter extensions by collection"),
    "Writing",
  );
  await page.getByLabel("Search extensions").fill("drafts");
  const card = page.getByRole("article", {
    name: "Collection helper",
    exact: true,
  });
  await expect(card).toBeVisible();
  const toggle = card.getByRole("switch", { name: "Enable Collection helper" });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await page.reload();
  await expect(
    page
      .getByRole("article", { name: "Collection helper", exact: true })
      .getByRole("switch"),
  ).toBeChecked();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await chooseOption(
    page.getByLabel("Filter extensions by status"),
    "disabled",
  );
  await expect(card).toHaveCount(0);
  await page
    .getByRole("button", { name: "Clear filters", exact: true })
    .click();
  await card.getByRole("button", { name: "Details", exact: true }).click();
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
  await expect(details).toContainText("No models assigned");
  const download = page.waitForEvent("download");
  await details.getByRole("button", { name: "Export SKILL.md" }).click();
  const exported = await download;
  expect(exported.suggestedFilename()).toBe("SKILL.md");
  expect(readFileSync((await exported.path())!, "utf8")).toContain(
    "group: Writing",
  );
  await details.getByRole("button", { name: "Configure", exact: true }).click();
  const editor = page.getByRole("dialog", {
    name: "Configure skill",
    exact: true,
  });
  await editor.getByLabel("Extension collection").fill("Research");
  await editor.getByLabel("Extension tags").fill("notes, clear");
  await editor.getByRole("button", { name: "Save skill", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Research collection" }),
  ).toContainText("Collection helper");
  await expect(card).toContainText("#notes");
  await card.getByRole("switch").click();
  await expect(card.getByRole("switch")).not.toBeChecked();
  await card.getByRole("button", { name: "Delete Collection helper" }).click();
  let deletion = page.getByRole("dialog", {
    name: "Delete skill",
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
  await card.getByRole("button", { name: "Delete Collection helper" }).click();
  deletion = page.getByRole("dialog", { name: "Delete skill", exact: true });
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
  await page.getByRole("button", { name: "Extensions", exact: true }).click();
  await page.getByRole("tab", { name: "MCP connections", exact: true }).click();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await chooseOption(
    page.getByLabel("Filter extensions by collection"),
    "Research",
  );
  const card = page.getByRole("article", {
    name: "Notes service",
    exact: true,
  });
  await card.getByRole("switch").click();
  await expect(card.getByRole("switch")).toBeChecked();
  await expect(card).toContainText("Needs a model");
  await card.getByRole("button", { name: "Details", exact: true }).click();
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
    name: "Delete MCP connection",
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
