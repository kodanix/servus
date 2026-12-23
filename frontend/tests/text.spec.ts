import { goTo } from "./nav-helpers";
import { chatResponse } from "./chat-helpers";
import { openChatSettings } from "./chat-helpers";
import { test, expect, venvPython } from "./fixtures";
import { execFileSync } from "node:child_process";
import type { Page } from "./fixtures";

const headers = { "X-Servus-Client": "1" };
const modelId = "text-fixture";

test("automatic context, manual override, compaction switch and quick rename persist", async ({
  page,
}) => {
  const chat = await (
    await page.request.post("/api/text/chats", {
      headers,
      data: { title: "Automatic context fixture", model_id: modelId },
    })
  ).json();
  await page.addInitScript((id) => {
    localStorage.setItem("servus.page", "text");
    localStorage.setItem("servus.chat", id);
  }, chat.id);
  await page.route("**/api/text/context/preview", (route) => {
    const data = route.request().postDataJSON();
    return route.fulfill({
      json: {
        context_window:
          data.context_mode === "manual" ? data.context_window : 16384,
        model_limit: 131072,
        status: data.context_mode === "manual" ? "manual" : "estimated",
        method: "fixture",
      },
    });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Rename conversation", exact: true })
    .click();
  await page.getByLabel("Conversation name").fill("Renamed from the header");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(
    page.getByRole("button", { name: "Rename conversation", exact: true }),
  ).toContainText("Renamed from the header");
  const dialog = await openChatSettings(page, "Model & memory");
  await expect(
    dialog.getByRole("combobox", { name: "Context sizing" }),
  ).toContainText("Automatic");
  await expect(
    dialog.getByText("16,384 tokens", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByLabel("Automatically compact this chat"),
  ).toBeChecked();
  await expect(
    dialog.getByRole("combobox", { name: "Automatic priority" }),
  ).toContainText("Longer conversations");
  await dialog
    .getByText("Context limits & memory reserve", { exact: true })
    .click();
  await expect(
    dialog.getByLabel("Preferred context", { exact: true }),
  ).toHaveValue("65536");
  await dialog.getByLabel("Preferred context", { exact: true }).fill("98304");
  await dialog.getByRole("combobox", { name: "Automatic priority" }).click();
  await page.getByRole("option", { name: /Faster replies/ }).click();
  await dialog.getByLabel("Automatically compact this chat").uncheck();
  await dialog.getByRole("combobox", { name: "Context sizing" }).click();
  await page
    .getByRole("option", { name: /Manual.*choose context capacity/ })
    .click();
  await dialog.getByLabel("Manual context capacity").fill("8192");
  await page.setViewportSize({ width: 360, height: 800 });
  expect(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBeTruthy();
  await page.screenshot({ path: "../artifacts/automatic-context-mobile.png" });
  await dialog.getByRole("button", { name: "Save settings" }).click();
  await expect(dialog).not.toBeVisible();
  const saved = await (
    await page.request.get(`/api/text/chats/${chat.id}`)
  ).json();
  expect(saved).toMatchObject({
    title: "Renamed from the header",
    context_mode: "manual",
    context_window: 8192,
    auto_compact: false,
    context_preference: "speed",
    context_target: 98304,
  });
  await page.reload();
  const reopened = await openChatSettings(page, "Model & memory");
  await expect(
    reopened.getByLabel("Automatically compact this chat"),
  ).not.toBeChecked();
  await expect(reopened.getByLabel("Manual context capacity")).toHaveValue(
    "8192",
  );
});

test("assistant run budgets are editable and persist without crowding chat", async ({
  page,
}) => {
  const chat = await (
    await page.request.post("/api/text/chats", {
      headers,
      data: { title: "Budget fixture", model_id: modelId },
    })
  ).json();
  await page.addInitScript((id) => {
    localStorage.setItem("servus.page", "text");
    localStorage.setItem("servus.chat", id);
  }, chat.id);
  await page.goto("/");
  const dialog = await openChatSettings(page, "Tools & workspace");
  await dialog.getByText("Run limits", { exact: true }).click();
  await expect(
    dialog.getByLabel("Steps per reply", { exact: true }),
  ).toHaveValue("32");
  await dialog.getByLabel("Steps per reply", { exact: true }).fill("64");
  await dialog.getByLabel("Minutes per reply", { exact: true }).fill("60");
  await dialog.getByRole("button", { name: "Save run limits" }).click();
  await expect(
    dialog.getByText("Run limits saved for future replies."),
  ).toBeVisible();
  expect(
    await (await page.request.get(`/api/text/chats/${chat.id}`)).json(),
  ).toMatchObject({ assistant_max_steps: 64, assistant_max_seconds: 3600 });
  await page.setViewportSize({ width: 360, height: 800 });
  expect(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBeTruthy();
  await dialog
    .getByLabel("Steps per reply", { exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: "../artifacts/chat-run-limits-mobile.png" });
  await page.reload();
  const reopened = await openChatSettings(page, "Tools & workspace");
  await reopened.getByText("Run limits", { exact: true }).click();
  await expect(
    reopened.getByLabel("Steps per reply", { exact: true }),
  ).toHaveValue("64");
});

for (const archived of [false, true]) {
  test(`permanently delete ${archived ? "archived" : "active"} chat with confirmation`, async ({
    page,
  }) => {
    const chat = await (
      await page.request.post("/api/text/chats", {
        headers,
        data: {
          title: archived
            ? "Archived deletion fixture"
            : "Active deletion fixture",
          model_id: modelId,
        },
      })
    ).json();
    if (archived)
      await page.request.patch(`/api/text/chats/${chat.id}`, {
        headers,
        data: { archived: true },
      });
    await page.addInitScript(
      ({ id }) => {
        if (sessionStorage.getItem("deletion-fixture-selected")) return;
        sessionStorage.setItem("deletion-fixture-selected", "true");
        localStorage.setItem("servus.page", "text");
        localStorage.setItem("servus.chat", id);
        localStorage.setItem(
          "servus.text.drafts",
          JSON.stringify({ [id]: "unsent fixture" }),
        );
      },
      { id: chat.id },
    );
    await page.goto("/");
    await openChatSettings(page);
    await page
      .getByRole("button", { name: "Delete chat", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Delete this chat?" });
    await expect(dialog).toContainText(chat.title);
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect(
      (await page.request.get(`/api/text/chats/${chat.id}`)).ok(),
    ).toBeTruthy();
    // What was added or made in the chat goes with it, unless the person keeps it.
    for (const name of ["one", "two"])
      await page.request.post(`/api/files?chat_id=${chat.id}`, {
        headers: {
          "X-Servus-Client": "1",
          "X-File-Name": `${name}-${archived}.txt`,
        },
        data: Buffer.from("text"),
      });
    await page
      .getByRole("button", { name: "Delete chat", exact: true })
      .click();
    const alsoFiles = dialog.getByRole("checkbox", {
      name: "Also delete its files and pictures (2)",
    });
    await expect(alsoFiles).toBeChecked();
    if (archived) await alsoFiles.uncheck();
    await page.setViewportSize({ width: 360, height: 800 });
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBeTruthy();
    await page.screenshot({
      path: `../artifacts/chat-delete-${archived ? "archived" : "active"}.png`,
    });
    await dialog.getByRole("button", { name: "Delete chat" }).click();
    await expect(dialog).not.toBeVisible();
    const left = (await (await page.request.get("/api/files")).json()).filter(
      (file: { name: string }) => file.name.endsWith(`-${archived}.txt`),
    );
    expect(left).toHaveLength(archived ? 2 : 0);
    expect(left.some((file: { leftover: boolean }) => file.leftover)).toBe(
      false,
    );
    await expect
      .poll(async () =>
        (await (await page.request.get("/api/text/chats")).json()).some(
          (c: { id: string }) => c.id === chat.id,
        ),
      )
      .toBeFalsy();
    await expect
      .poll(() =>
        page.evaluate(
          (id) =>
            JSON.parse(localStorage.getItem("servus.text.drafts") || "{}")[id],
          chat.id,
        ),
      )
      .toBeUndefined();
    expect(
      (await (await page.request.get("/api/text/models")).json()).some(
        (m: { id: string }) => m.id === modelId,
      ),
    ).toBeTruthy();
    expect(
      await page.evaluate(() => localStorage.getItem("servus.chat")),
    ).toBeNull();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.reload();
    await expect(
      page.getByRole("button", { name: "New chat", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => localStorage.getItem("servus.chat")),
    ).toBeNull();
  });
}

test("assistant context usage explains trimming without hiding the reply", async ({
  page,
}) => {
  const chat = await (
    await page.request.post("/api/text/chats", {
      headers,
      data: { title: "Working memory fixture", model_id: modelId },
    })
  ).json();
  await page.route(`**/api/text/chats/${chat.id}{,/updates*}`, (route) =>
    route.fulfill({
      json: chatResponse(route.request().url(), {
        ...chat,
        messages: [
          {
            id: "context-reply",
            role: "assistant",
            content: "The code word is BLUE.",
            status: "completed",
            assistant_context: {
              input_tokens: 7048,
              original_input_tokens: 86732,
              context_window: 16384,
              reserved_output_tokens: 1536,
              omitted_turns: 1,
              compacted_tool_results: 1,
              context_sources: [],
            },
          },
        ],
      }),
    }),
  );
  await page.addInitScript((id) => {
    localStorage.setItem("servus.page", "text");
    localStorage.setItem("servus.chat", id);
  }, chat.id);
  await page.goto("/");
  await expect(
    page.getByText("The code word is BLUE.", { exact: true }),
  ).toBeVisible();
  const details = page.locator(".chat-context-usage");
  await expect(details.locator("summary")).toContainText(
    "Automatically trimmed",
  );
  expect(await details.getAttribute("open")).toBeNull();
  await details.locator("summary").click();
  await expect(details).toContainText(
    "The full conversation and action results are still saved",
  );
  await page.setViewportSize({ width: 360, height: 800 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBeTruthy();
  await page.screenshot({ path: "../artifacts/chat-context-mobile.png" });
});

test("GGUF import selects one pinned quantization and fits narrow screens", async ({
  page,
}) => {
  const chat = await (
    await page.request.post("/api/text/chats", {
      headers,
      data: { title: "GGUF import", model_id: modelId },
    })
  ).json();
  await page.addInitScript((id) => {
    localStorage.setItem("servus.page", "text");
    localStorage.setItem("servus.chat", id);
  }, chat.id);
  const filename = "Huihui-Qwen3.8-27B-abliterated-Q3_K.gguf";
  await page.route("**/api/text/models/inspect", (route) =>
    route.fulfill({
      json: {
        id: "huihui-ai/example-GGUF",
        revision: "a".repeat(40),
        family: "GGUF",
        format: "GGUF",
        size_bytes: 0,
        license: "apache-2.0",
        variants: [
          { filename, size_bytes: 13500736800, compatible: true },
          {
            filename: "mmproj.gguf",
            size_bytes: 1000,
            compatible: false,
            reason: "Vision projector",
          },
        ],
      },
    }),
  );
  let imported: Record<string, any> | undefined;
  await page.route("**/api/text/models/hub", async (route) => {
    imported = route.request().postDataJSON();
    await route.fulfill({ status: 202, json: { id: "gguf-job" } });
  });
  await page.goto("/");
  const settings = await openChatSettings(page, "Model & memory");
  await settings
    .getByRole("button", { name: "Text models", exact: true })
    .click();
  await page.getByLabel("Text model repository").fill("huihui-ai/example-GGUF");
  await page
    .getByRole("button", { name: "Inspect model", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Import text model", exact: true }),
  ).toBeDisabled();
  await page.getByRole("combobox", { name: "GGUF quantization" }).click();
  await expect(
    page.getByRole("option", { name: /mmproj.gguf/ }),
  ).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("option", { name: new RegExp(filename) }).click();
  await page.getByText("Memory settings", { exact: true }).click();
  await page.getByRole("combobox", { name: "GGUF GPU usage" }).click();
  await page.getByRole("option", { name: "CPU only", exact: true }).click();
  await page.screenshot({ path: "../artifacts/gguf-import-desktop.png" });
  await page.setViewportSize({ width: 360, height: 800 });
  const dialog = page.getByRole("dialog", { name: "Chat models" });
  expect(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBeTruthy();
  await page
    .getByRole("button", { name: "Import text model", exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: "../artifacts/gguf-import-mobile.png" });
  await page
    .getByRole("button", { name: "Import text model", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  expect(imported?.filename).toBe(filename);
  expect(imported?.source).toBe(
    `https://huggingface.co/huihui-ai/example-GGUF/tree/${"a".repeat(40)}`,
  );
  expect(imported?.runtime_config.gpu_layers).toBe(0);
});

test("screenshots upload into the chat, remain visible and fit a narrow composer", async ({
  page,
}) => {
  const response = await page.request.post("/api/text/chats", {
    headers,
    data: { title: "Screenshot reader", model_id: modelId },
  });
  let chat = await response.json();
  await page.addInitScript((id) => {
    localStorage.setItem("servus.page", "text");
    localStorage.setItem("servus.chat", id);
  }, chat.id);
  await page.route(`**/api/text/chats/${chat.id}{,/updates*}`, (route) =>
    route.fulfill({ json: chatResponse(route.request().url(), chat) }),
  );
  const uploaded: { id: string; url: string }[] = [];
  page.on("response", async (response) => {
    if (
      response.url().endsWith(`/chats/${chat.id}/attachments`) &&
      response.status() === 201
    )
      uploaded.push(await response.json());
  });
  await page.route(`**/api/text/chats/${chat.id}/messages`, async (route) => {
    const request = route.request().postDataJSON();
    expect(request.attachment_ids).toHaveLength(1);
    chat = {
      ...chat,
      messages: [
        {
          id: "screenshot-message",
          role: "user",
          status: "completed",
          content: request.content,
          attachments: uploaded,
          created_at: new Date().toISOString(),
        },
      ],
    };
    await route.fulfill({ status: 202, json: chat });
  });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Add files or pictures" }),
  ).toBeVisible();
  const image = await page.screenshot({
    clip: { x: 0, y: 0, width: 400, height: 200 },
  });
  await page.getByLabel("Files to attach").setInputFiles({
    name: "screen.png",
    mimeType: "image/png",
    buffer: image,
  });
  await expect(
    page.getByRole("button", { name: "Remove screen.png" }),
  ).toBeVisible();
  await expect(
    page.getByText("Servus reads the text in pictures, not what they show."),
  ).toBeVisible();
  await page.setViewportSize({ width: 320, height: 740 });
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeInViewport();
  expect(
    await page
      .locator(".chat-composer")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBeTruthy();
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Extracted text · OCR")).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByRole("article")).toContainText(
    "What does this picture say?",
  );
  await expect(
    page.getByRole("button", { name: "Remove screen.png" }),
  ).toHaveCount(0);
  await page.screenshot({ path: "../artifacts/web-chat-mobile.png" });
});

test("web tools have a project choice, readable sources and file results", async ({
  page,
}) => {
  const project = await (
    await page.request.post("/api/projects", {
      headers,
      data: { name: "Web research" },
    })
  ).json();
  const chat = await (
    await page.request.post("/api/text/chats", {
      headers,
      data: {
        title: "Web research chat",
        model_id: modelId,
        assistant_enabled: true,
      },
    })
  ).json();
  await page.addInitScript((id) => {
    localStorage.setItem("servus.page", "text");
    localStorage.setItem("servus.chat", id);
  }, chat.id);
  await page.goto("/");
  await openChatSettings(page, "Tools & workspace");
  await page.getByRole("combobox", { name: "Download project" }).click();
  await page.getByRole("option", { name: "Web research", exact: true }).click();
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/text/chats/${chat.id}`)).json())
          .web_project_id,
    )
    .toBe(project.id);
  await expect(page.getByText("Private browser · closed")).toBeVisible();
  await page.screenshot({ path: "../artifacts/web-chat-settings.png" });
  const fileId = "abcdefabcdefabcdefabcdefabcdefab";
  await page.route(`**/api/text/chats/${chat.id}{,/updates*}`, (route) =>
    route.fulfill({
      json: chatResponse(route.request().url(), {
        ...chat,
        web_project_id: project.id,
        messages: [
          {
            id: "web-answer",
            role: "assistant",
            status: "completed",
            content: "Read the source and saved the file.",
            created_at: new Date().toISOString(),
            actions: [
              {
                id: "search-action",
                tool: "web_search",
                status: "completed",
                arguments: { query: "Python" },
                result: {
                  sources: [
                    {
                      title: "Python official site",
                      url: "https://www.python.org/",
                    },
                  ],
                },
              },
              {
                id: "download-action",
                tool: "download_file",
                status: "completed",
                arguments: {},
                result: {
                  job: {
                    result: {
                      id: fileId,
                      name: "reference.txt",
                      status: "completed",
                      size_bytes: 128,
                      download_url: `/api/web/files/${fileId}/content`,
                    },
                  },
                },
              },
            ],
          },
        ],
      }),
    }),
  );
  await page.reload();
  const steps = page.getByRole("group", { name: "What the assistant did" });
  await steps.getByRole("button", { name: "All 2 steps" }).click();
  await expect(steps.getByText("Searched the web")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Python official site" }),
  ).toHaveAttribute("href", "https://www.python.org/");
  await expect(
    page.getByRole("link", { name: /reference.txt/ }),
  ).toHaveAttribute("href", `/api/web/files/${fileId}/content`);
  await page.screenshot({ path: "../artifacts/web-chat-results.png" });
});

async function openReadingFixture(page: Page) {
  const chat = await (
    await page.request.post("/api/text/chats", {
      headers,
      data: { title: "A little room to think", model_id: modelId },
    })
  ).json();
  const content = [
    "Help me plan a relaxed weekend. I'd like to spend some time outside and make room for a small creative project.",
    "## Keep it simple\n\nGive each day one thing to look forward to, with plenty of space around it.\n\n- **Saturday morning:** take a walk somewhere green.\n- **Saturday afternoon:** spend an hour sketching, writing, or making something.\n- **Sunday:** cook a favorite meal and leave the rest open.\n\nYou don't need to fill every hour for it to be a good weekend.",
    "That sounds good. Can you suggest a small writing project?",
    "Write a short scene about a place you know well. Pick three details: a sound, a color, and something someone left behind.\n\nStart with ten minutes. Stop when you have one paragraph you like.",
  ];
  await page.route(`**/api/text/chats/${chat.id}{,/updates*}`, (route) =>
    route.fulfill({
      json: chatResponse(route.request().url(), {
        ...chat,
        messages: content.map((text, index) => ({
          id: `reading-${index}`,
          role: index % 2 ? "assistant" : "user",
          content: text,
          status: "completed",
          model_name: "Local chat fixture",
          created_at: new Date().toISOString(),
        })),
      }),
    }),
  );
  await page.addInitScript((id) => {
    localStorage.setItem("servus.page", "text");
    localStorage.setItem("servus.chat", id);
  }, chat.id);
  await page.goto("/");
  await expect(page.getByRole("article")).toHaveCount(4);
  return chat;
}

test.beforeEach(async ({ page }) => {
  const system = await (await page.request.get("/api/system")).json();
  execFileSync(
    venvPython,
    [
      "-c",
      `
import sys
from pathlib import Path
from servus.core.config import Settings
from servus.infrastructure.persistence.store import Store
store = Store(Settings(data_dir=Path(sys.argv[1]), projects_dir=Path(sys.argv[2])))
store.put('text_model', {'id':'text-fixture','name':'Local chat fixture','family':'qwen2','path':'test-fixture','size_bytes':1000000,'license':'apache-2.0','source':'local','repo':None})
store.close()
`,
      system.data_dir,
      system.projects_dir,
    ],
    { windowsHide: true },
  );
});

test("chat creation, explicit context, settings, archive and reload persist", async ({
  page,
}, testInfo) => {
  const sourceTitle = `Reference notebook ${testInfo.repeatEachIndex}`;
  const chatTitle = `My writing chat ${testInfo.repeatEachIndex}`;
  await page.goto("/");
  await goTo(page, "Chat");
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  // "New chat" opens an empty chat again if there is one, so the source comes after it.
  const source = await (
    await page.request.post("/api/text/chats", {
      headers,
      data: { title: sourceTitle, model_id: modelId },
    })
  ).json();
  await expect(
    page.getByRole("button", { name: "Other chats", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Chat settings", exact: true })
    .click();
  await page.getByLabel("Chat title", { exact: true }).fill(chatTitle);
  await page.getByLabel("Chat instructions").fill("Use short paragraphs.");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.locator(".chat-rename-title")).toContainText(chatTitle);
  await page.getByRole("button", { name: "Other chats", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("checkbox", { name: `${sourceTitle} 0 messages`, exact: true })
    .check();
  await page.getByRole("button", { name: "Save context" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Other chats: 1/ }),
  ).toBeVisible();
  const id = await page.evaluate(() => localStorage.getItem("servus.chat"));
  const chat = await (await page.request.get(`/api/text/chats/${id}`)).json();
  expect(chat.context_chat_ids).toEqual([source.id]);
  expect(
    (await (await page.request.get(`/api/text/chats/${source.id}`)).json())
      .context_chat_ids,
  ).toEqual([]);
  await page
    .getByLabel("Message", { exact: true })
    .fill("A draft worth keeping");
  await page.reload();
  // The app reopens Text and restores the selected conversation by itself.
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue(
    "A draft worth keeping",
  );
  await expect(
    page.getByRole("button", { name: /^Other chats: 1/ }),
  ).toBeVisible();
  await openChatSettings(page);
  await page.getByRole("button", { name: "Archive chat", exact: true }).click();
  await page.getByRole("button", { name: "Chat list options" }).click();
  await page.getByRole("menuitem", { name: "Archived chats" }).click();
  await page.locator(".chat-list-item").filter({ hasText: chatTitle }).click();
  await expect(page.locator(".archived-chat-banner")).toContainText(
    "messages are saved",
  );
  await page
    .locator(".archived-chat-banner")
    .getByRole("button", { name: "Restore chat" })
    .click();
  await expect(page.getByLabel("Message", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Other chats: 1/ }).click();
  await page.getByRole("button", { name: "Clear selection" }).click();
  await page.getByRole("button", { name: "Save context" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "Other chats", exact: true }),
  ).toBeVisible();
});

test("sending, streamed text, safe markdown and stopping work in the conversation", async ({
  page,
}) => {
  const created = await (
    await page.request.post("/api/text/chats", {
      headers,
      data: { title: "Streaming check", model_id: modelId },
    })
  ).json();
  let chat = created;
  let sent = "";
  let stopped = false;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(`**/api/text/chats/${created.id}{,/updates*}`, (route) =>
    route.fulfill({ json: chatResponse(route.request().url(), chat) }),
  );
  await page.route(
    `**/api/text/chats/${created.id}/messages`,
    async (route) => {
      sent = route.request().postDataJSON().content;
      chat = {
        ...chat,
        messages: [
          {
            id: "user-message",
            role: "user",
            content: sent,
            status: "completed",
            created_at: new Date().toISOString(),
          },
          {
            id: "reply",
            role: "assistant",
            content:
              "## Local reply\n\n- First point\n- Second point\n\n```python\nprint('hello')\n```\n\n<script>window.bad = true</script>\n\n![remote](https://example.com/private.png)",
            status: "running",
            model_name: "Local chat fixture",
            context_sources: [],
            created_at: new Date().toISOString(),
          },
        ],
      };
      await route.fulfill({ status: 202, json: chat });
    },
  );
  await page.route(`**/api/text/chats/${created.id}/stop`, async (route) => {
    stopped = true;
    chat = {
      ...chat,
      messages: chat.messages.map((m: { id: string }) =>
        m.id === "reply"
          ? {
              ...m,
              status: "cancelled",
              error: "Stopped. Partial text is kept.",
            }
          : m,
      ),
    };
    await route.fulfill({ json: { status: "cancelled" } });
  });
  await page.goto("/");
  await goTo(page, "Chat");
  await page
    .locator(".chat-list-item")
    .filter({ hasText: "Streaming check" })
    .click();
  await page
    .getByLabel("Message", { exact: true })
    .fill("Tell me something useful");
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
  await page.getByLabel("Message", { exact: true }).press("Enter");
  await expect(
    page.getByRole("heading", { name: "Local reply" }),
  ).toBeVisible();
  expect(sent).toBe("Tell me something useful");
  await expect(page.locator(".chat-message-content pre")).toContainText(
    "print('hello')",
  );
  await expect(page.locator(".chat-message-content img")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => (window as typeof window & { bad?: boolean }).bad,
    ),
  ).toBeUndefined();
  await expect(
    page.getByRole("button", { name: "Chat settings" }),
  ).toBeEnabled();
  const settings = await openChatSettings(page);
  await expect(settings.getByLabel("Chat instructions")).toBeDisabled();
  await expect(
    settings.getByRole("button", { name: "Save settings" }),
  ).toBeDisabled();
  await settings.getByRole("tab", { name: "Model & memory" }).click();
  await expect(
    settings.getByRole("combobox", { name: "Context sizing" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Stop reply" }).click();
  await expect(
    page.getByText("Stopped. Partial text is kept.", { exact: true }),
  ).toBeVisible();
  expect(stopped).toBe(true);
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("text import preview is actionable and model use updates the chat", async ({
  page,
}) => {
  await page.goto("/");
  await goTo(page, "Chat");
  const settings = await openChatSettings(page, "Model & memory");
  await settings
    .getByRole("button", { name: "Text models", exact: true })
    .click();
  await page
    .getByLabel("Text model repository")
    .fill("https://example.com/model");
  await page
    .getByRole("button", { name: "Inspect model", exact: true })
    .click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "huggingface.co",
  );
  await page
    .getByRole("button", { name: "Local file or folder", exact: true })
    .click();
  await expect(
    page.getByLabel("Text model folder", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("GGUF");
  await page
    .locator(".text-installed-models > div")
    .filter({ hasText: "Local chat fixture" })
    .getByRole("button", { name: "Use", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Chat model")).toHaveText("Local chat fixture");
});

test("mobile chat navigation, context controls and composer fit", async ({
  page,
}) => {
  const chat = await (
    await page.request.post("/api/text/chats", {
      headers,
      data: { title: "Mobile conversation", model_id: modelId },
    })
  ).json();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await goTo(page, "Chat");
  await page.getByRole("button", { name: "Open menu", exact: true }).click();
  await page
    .locator(".chat-list-item")
    .filter({ hasText: "Mobile conversation" })
    .click();
  await expect(page.getByLabel("Message", { exact: true })).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page
    .getByRole("button", {
      name: "Choose which other chats this conversation can see",
    })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Save context" }).click();
  await page
    .getByRole("button", { name: "Chat settings", exact: true })
    .click();
  await page.getByLabel("Chat title", { exact: true }).fill("Mobile notes");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  expect(
    (await (await page.request.get(`/api/text/chats/${chat.id}`)).json()).title,
  ).toBe("Mobile notes");
  const box = await page
    .getByRole("button", { name: "Send message" })
    .boundingBox();
  expect(box!.y + box!.height).toBeLessThan(844);
});

test("conversation space, chat drawer and keyboard settings keep chat readable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openReadingFixture(page);
  const conversation = page.getByRole("region", { name: "Chat conversation" });
  await expect(conversation.locator(".chat-workspace-panel")).toHaveCount(0);
  expect(
    await page
      .locator(".chat-scroll")
      .evaluate(
        (el) => el.clientHeight / el.closest(".chat-main")!.clientHeight,
      ),
  ).toBeGreaterThan(0.7);
  await expect(page.locator(".chat-message-content").first()).toHaveCSS(
    "font-size",
    "15px",
  );
  await page.locator(".chat-scroll").evaluate((el) => {
    el.scrollTop = 0;
  });
  await page.screenshot({ path: "../artifacts/chat-clean-desktop.png" });

  // On a phone the list leaves the whole width to the conversation until it is asked for.
  await page.setViewportSize({ width: 390, height: 844 });
  const list = page.getByRole("region", { name: "Conversations" });
  await expect(list).toBeHidden();
  await expect
    .poll(async () => (await conversation.boundingBox())!.width)
    .toBe(390);
  await page
    .getByRole("button", { name: "Open menu", exact: true })
    .press("Enter");
  await expect(list).toBeVisible();
  await list.getByRole("button", { name: "Chat list options" }).press("Enter");
  await page.getByRole("menuitem", { name: "Search chats" }).press("Enter");
  await expect(
    list.getByRole("textbox", { name: "Search chats", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Close menu", exact: true })
    .click({ position: { x: 380, y: 400 } });
  await expect(list).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(list).toBeVisible();

  const dialog = await openChatSettings(page);
  await dialog
    .getByLabel("Chat instructions")
    .fill("Keep this draft while I check other settings.");
  await dialog.getByRole("tab", { name: "Conversation", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    dialog.getByRole("tab", { name: "Tools & workspace" }),
  ).toBeFocused();
  await expect(
    dialog.getByRole("button", { name: "Tools & connections", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("End");
  await expect(
    dialog.getByRole("combobox", { name: "Context sizing" }),
  ).toBeVisible();
  await page.screenshot({ path: "../artifacts/chat-clean-settings.png" });
  await page.keyboard.press("Home");
  await expect(dialog.getByLabel("Chat instructions")).toHaveValue(
    "Keep this draft while I check other settings.",
  );
  await expect(dialog.getByRole("link", { name: "Export chat" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Chat settings", exact: true }),
  ).toBeFocused();
});

test("phone and short laptop layouts keep messages and a growing composer in view", async ({
  page,
}) => {
  await openReadingFixture(page);
  const message = page.getByLabel("Message", { exact: true });
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
    { width: 320, height: 640 },
  ]) {
    await page.setViewportSize(viewport);
    await message.fill("");
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    expect(
      await page
        .locator(".chat-scroll")
        .evaluate(
          (el) => el.clientHeight / el.closest(".chat-main")!.clientHeight,
        ),
    ).toBeGreaterThan(0.6);
    await expect(message).toHaveCSS("font-size", "16px");
    const collapsed = (await message.boundingBox())!.height;
    await message.fill(
      Array.from({ length: 20 }, (_, i) => `A draft line ${i}`).join("\n"),
    );
    expect((await message.boundingBox())!.height).toBeGreaterThan(collapsed);
    expect((await message.boundingBox())!.height).toBeLessThanOrEqual(160);
    const send = await page
      .getByRole("button", { name: "Send message" })
      .boundingBox();
    expect(send!.y + send!.height).toBeLessThan(viewport.height);
    await message.fill("");
    await expect
      .poll(async () => (await message.boundingBox())!.height)
      .toBe(collapsed);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "../artifacts/chat-clean-mobile.png" });
});
