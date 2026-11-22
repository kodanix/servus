import { openChatSettings } from "./chat-helpers";
import { chooseOption } from "./select-helper";
import { test, expect } from "./fixtures";
import { execFileSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";

const headers = { "X-Servus-Client": "1" };
async function fixture(page: import("@playwright/test").Page) {
  const system = await (await page.request.get("/api/system")).json();
  execFileSync(
    path.resolve("../.venv/Scripts/python.exe"),
    [
      "-c",
      `
import sys
from pathlib import Path
from servus.core.config import Settings
from servus.infrastructure.persistence.store import Store
from servus.core.identity import now
s=Store(Settings(data_dir=Path(sys.argv[1]), projects_dir=Path(sys.argv[2])))
s.put('text_model', {'id':'ops-model','name':'Operations fixture','family':'qwen2','path':'not-a-real-model','size_bytes':1000,'license':'mit','source':'local','repo':None})
s.put('job', {'id':'ops-failed','kind':'text','title':'Interrupted fixture reply','status':'failed','progress':20,'created_at':now(),'message':'Interrupted when the app closed.','interrupted':True,'dismissed':True,'lane':'compute','output_ids':[],'project_id':None})
s.close()
`,
      system.data_dir,
      system.projects_dir,
    ],
    { windowsHide: true },
  );
  return system;
}

async function openArchivedActivity(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Insights", exact: true }).click();
  await page.getByRole("tab", { name: "Workspace tools" }).click();
  await page.getByText("Archived pages", { exact: true }).click();
  await page.getByRole("button", { name: "Open archived Activity" }).click();
  await expect(
    page.getByRole("heading", { name: "Activity (archived)" }),
  ).toBeVisible();
}

test("Activity filters, model memory controls and storage forms work on desktop and mobile", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/");
  await openArchivedActivity(page);
  await chooseOption(page.getByLabel("Filter activity"), "failed");
  await expect(
    page.getByText("Interrupted fixture reply", { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Automatic model unloading")).toContainText(
    "Keep loaded (default)",
  );
  await chooseOption(page.getByLabel("Automatic model unloading"), "5");
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/api/runtime")).json()).idle_minutes,
    )
    .toBe(5);
  await expect(
    page.getByText("The model unloads after 5 idle minutes.", { exact: false }),
  ).toBeVisible();
  await chooseOption(page.getByLabel("Automatic model unloading"), "0");
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/api/runtime")).json()).idle_minutes,
    )
    .toBe(0);
  await page.reload();
  await openArchivedActivity(page);
  await expect(page.getByLabel("Automatic model unloading")).toContainText(
    "Keep loaded (default)",
  );
  await expect(
    page.getByText(
      "The last chat you send a message in keeps its model ready",
      {
        exact: false,
      },
    ),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Backups & storage" }).click();
  await expect(
    page.getByRole("heading", { name: "Move the model library" }),
  ).toBeVisible();
  await page
    .getByLabel("Backup folder", { exact: true })
    .fill("Z:\\missing-backup-folder");
  await page
    .getByRole("button", { name: "Create backup", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("existing folder");
  await page.screenshot({
    path: "../artifacts/operations-storage-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByLabel("Restore folder")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.screenshot({
    path: "../artifacts/operations-storage-mobile.png",
    fullPage: true,
  });
});

test("save and apply a model profile, duplicate chat, and inspect benchmark controls", async ({
  page,
}) => {
  await fixture(page);
  const chat = await (
    await page.request.post("/api/text/chats", {
      headers,
      data: { model_id: "ops-model", title: "Profile fixture" },
    })
  ).json();
  await page.addInitScript((id) => {
    localStorage.setItem("servus.chat", id);
    localStorage.setItem("servus.page", "text");
  }, chat.id);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Model profiles", exact: true })
    .click();
  await page.getByLabel("Profile name").fill("Coding fixture");
  await page.getByLabel("Profile instructions").fill("Explain code clearly.");
  await page.getByRole("button", { name: "Save & use profile" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/text/chats/${chat.id}`)).json())
          .system_prompt,
    )
    .toBe("Explain code clearly.");
  await openChatSettings(page);
  await page.getByRole("button", { name: "Duplicate conversation" }).click();
  await expect(page.locator(".chat-header-title")).toContainText(
    "Copy: Profile fixture",
  );
  await page.getByRole("button", { name: "Insights", exact: true }).click();
  await page.getByRole("tab", { name: "Hardware", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Model benchmark" }),
  ).toBeVisible();
  await chooseOption(page.getByLabel("Benchmark model"), "ops-model");
  await expect(
    page.getByRole("checkbox", { name: "Measure a cold start" }),
  ).toBeChecked();
  await page.screenshot({
    path: "../artifacts/operations-benchmark-desktop.png",
    fullPage: true,
  });
});

test("backup and restore through the interface preserves the active workspace", async ({
  page,
}) => {
  const system = await fixture(page);
  const root = path.dirname(system.data_dir);
  const backupDir = path.join(root, "backups-ui");
  fs.mkdirSync(backupDir, { recursive: true });
  await page.goto("/");
  await page.getByRole("button", { name: "Insights", exact: true }).click();
  await page.getByRole("tab", { name: "Workspace tools" }).click();
  await page.getByText("Archived pages", { exact: true }).click();
  await page.getByRole("button", { name: "Open archived Activity" }).click();
  await page.getByRole("tab", { name: "Backups & storage" }).click();
  await page.getByLabel("Backup folder", { exact: true }).fill(backupDir);
  await page
    .getByRole("button", { name: "Create backup", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Use for restore" }).first(),
  ).toBeVisible({ timeout: 15000 });
  await page.getByRole("button", { name: "Use for restore" }).first().click();
  await expect(page.getByLabel("Backup ZIP path")).toHaveValue(
    /servus-backup.*\.zip/,
  );
  const destination = path.join(root, "restore-ui");
  await page.getByLabel("Restore folder").fill(destination);
  await page.getByRole("button", { name: "Restore to new folder" }).click();
  await expect
    .poll(
      () => fs.existsSync(path.join(destination, "Start-Restored-Servus.cmd")),
      { timeout: 15000 },
    )
    .toBeTruthy();
  expect((await (await page.request.get("/api/system")).json()).data_dir).toBe(
    system.data_dir,
  );
});

test("branch and edit controls preserve the original transcript", async ({
  page,
}) => {
  const system = await fixture(page);
  const chat = await (
    await page.request.post("/api/text/chats", {
      headers,
      data: { model_id: "ops-model", title: "Branch fixture" },
    })
  ).json();
  execFileSync(
    path.resolve("../.venv/Scripts/python.exe"),
    [
      "-c",
      `
import sys
from pathlib import Path
from servus.core.config import Settings
from servus.infrastructure.persistence.store import Store
from servus.core.identity import now
s=Store(Settings(data_dir=Path(sys.argv[1]), projects_dir=Path(sys.argv[2])))
c=s.get('chat',sys.argv[3]); c['messages']=[{'id':'user-branch','role':'user','content':'Original question','status':'completed','created_at':now()}, {'id':'reply-branch','role':'assistant','content':'Original answer','status':'completed','created_at':now()}]
s.persist('chat',c,Path(c['folder'])/'chat.json'); s.close()
`,
      system.data_dir,
      system.projects_dir,
      chat.id,
    ],
    { windowsHide: true },
  );
  await page.addInitScript((id) => {
    localStorage.setItem("servus.chat", id);
    localStorage.setItem("servus.page", "text");
  }, chat.id);
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Regenerate in a branch" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit & retry" }).click();
  await expect(page.getByLabel("Edit message")).toHaveValue(
    "Original question",
  );
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Branch from here" }).last().click();
  await expect(page.locator(".chat-header-title")).toContainText(
    "Branch: Branch fixture",
  );
  const original = await (
    await page.request.get(`/api/text/chats/${chat.id}`)
  ).json();
  expect(original.messages).toHaveLength(2);
  await page.screenshot({
    path: "../artifacts/operations-chat-desktop.png",
    fullPage: true,
  });
});
