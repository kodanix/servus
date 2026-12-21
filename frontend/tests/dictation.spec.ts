import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "./fixtures";
import { chatResponse } from "./chat-helpers";

async function fixture(
  page: Page,
  options: {
    ready?: boolean;
    denied?: boolean;
    delayed?: boolean;
    realAudio?: boolean;
    finalFailure?: boolean;
    permissionDelay?: number;
  } = {},
) {
  let uploads = 0,
    setups = 0,
    sends = 0;
  let ready = options.ready !== false;
  const sent: string[] = [];
  const chat = {
    id: "dictation-chat",
    title: "Dictation test",
    model_id: "speech-fixture",
    context_window: 4096,
    max_tokens: 128,
    temperature: 0.7,
    system_prompt: "",
    messages: [] as Record<string, unknown>[],
    context_chat_ids: [],
    archived: false,
    updated_at: new Date().toISOString(),
    folder: "fixture",
    message_count: 0,
    preview: "",
    active: false,
    assistant_enabled: false,
  };
  await page.route("**/api/text/chats/page?*", (route) =>
    route.fulfill({ json: { items: [chat], total: 1, next_cursor: null } }),
  );
  await page.route("**/api/text/chats/dictation-chat{,/updates*}", (route) =>
    route.fulfill({ json: chatResponse(route.request().url(), chat) }),
  );
  const status = () => ({
    ready,
    runtime_available: true,
    model_name: "Whisper Small Â· multilingual",
    download_bytes: 486212372,
    max_seconds: 120,
    setup_job: null,
    preferences: {
      warm_seconds: 60,
      hotwords: "",
      use_draft_context: true,
      corrections_enabled: false,
      corrections: [],
      voice_commands: false,
    },
  });
  await page.route("**/api/dictation/status", (route) =>
    route.fulfill({ json: status() }),
  );
  await page.route("**/api/dictation/setup", (route) => {
    setups++;
    ready = true;
    return route.fulfill({ status: 202, json: status() });
  });
  await page.route("**/api/dictation/sessions", (route) =>
    route.fulfill({
      json: {
        id: "synthetic-live",
        sample_rate: 16000,
        max_seconds: 120,
        max_chunk_bytes: 192000,
      },
    }),
  );
  await page.route("**/api/dictation/sessions/*", (route) =>
    route.fulfill({ json: { cancelled: true } }),
  );
  await page.route("**/api/dictation/sessions/*/chunks?*", async (route) => {
    uploads++;
    const url = new URL(route.request().url());
    const final = url.searchParams.get("final") === "true";
    const text =
      final || url.searchParams.get("sequence") !== "0"
        ? "Jó reggelt! Hogy vagy ma?"
        : "Jó reggelt!";
    if (!final)
      expect(route.request().postDataBuffer()!.length).toBeGreaterThan(0);
    if (options.delayed)
      await new Promise((resolve) => setTimeout(resolve, 1500));
    if (final && options.finalFailure) {
      await route.fulfill({
        status: 503,
        json: { detail: "Recognition failed" },
      });
      return;
    }
    await route.fulfill({
      json: {
        text,
        final,
        committed_text: final ? text : "",
        partial_text: final ? "" : text,
        language: "hu",
        language_probability: 0.98,
        seconds: 2,
      },
    });
  });
  await page.route("**/api/text/chats/*/messages", (route) => {
    sends++;
    const content = route.request().postDataJSON().content;
    sent.push(content);
    chat.messages.push({
      id: `sent-${sends}`,
      role: "user",
      content,
      status: "completed",
    });
    return route.fulfill({ json: chat });
  });
  await page.route("**/api/text/models", (route) =>
    route.fulfill({
      json: [
        {
          id: "speech-fixture",
          name: "Fixture model",
          source: "local",
          family: "qwen2",
          size_bytes: 1000,
        },
      ],
    }),
  );
  await page.addInitScript(
    ({ denied, realAudio, permissionDelay }) => {
      localStorage.setItem("servus.page", "text");
      localStorage.setItem("servus.chat", "dictation-chat");
      const state = {
        requests: 0,
        stopped: 0,
        allowed: false,
        constraints: null as MediaStreamConstraints | null,
        devices: [
          { deviceId: "desk", kind: "audioinput", label: "Desk microphone" },
          { deviceId: "headset", kind: "audioinput", label: "USB headset" },
        ],
      };
      (window as any).speechFixture = state;
      Object.defineProperty(navigator.mediaDevices, "enumerateDevices", {
        configurable: true,
        value: async () =>
          state.allowed
            ? state.devices
            : [{ deviceId: "", kind: "audioinput", label: "" }],
      });
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        configurable: true,
        value: async (constraints: MediaStreamConstraints) => {
          state.requests++;
          state.constraints = constraints;
          if (permissionDelay)
            await new Promise((resolve) =>
              setTimeout(resolve, permissionDelay),
            );
          if (denied) throw new DOMException("Denied", "NotAllowedError");
          const selected = (constraints.audio as MediaTrackConstraints)
            ?.deviceId as { exact?: string } | undefined;
          if (
            selected?.exact &&
            !state.devices.some((item) => item.deviceId === selected.exact)
          )
            throw new DOMException("Unavailable", "OverconstrainedError");
          state.allowed = true;
          if (realAudio) {
            const context = new AudioContext();
            const tone = context.createOscillator();
            const destination = context.createMediaStreamDestination();
            tone.connect(destination);
            tone.start();
            await context.resume();
            for (const track of destination.stream.getTracks()) {
              const stop = track.stop.bind(track);
              track.stop = () => {
                state.stopped++;
                stop();
                void context.close().catch(() => {});
              };
            }
            return destination.stream;
          }
          return {
            getTracks: () => [
              {
                stop: () => {
                  state.stopped++;
                },
              },
            ],
          };
        },
      });
      if (realAudio) return;
      class FakeContext {
        audioWorklet = { addModule: async () => {} };
        destination = {};
        createMediaStreamSource() {
          return { connect() {}, disconnect() {} };
        }
        createGain() {
          return { gain: { value: 0 }, connect() {}, disconnect() {} };
        }
        async resume() {}
        async close() {}
      }
      class FakeWorklet {
        port = {
          onmessage: null as any,
          postMessage: () =>
            queueMicrotask(() =>
              this.port.onmessage?.({ data: { flushed: true } }),
            ),
          close() {},
        };
        constructor() {
          (state as any).emit = (seconds = 1) =>
            this.port.onmessage?.({
              data: { pcm: new Int16Array(16000 * seconds).buffer },
            });
        }
        connect() {}
        disconnect() {}
      }
      (window as any).AudioContext = FakeContext;
      (window as any).AudioWorkletNode = FakeWorklet;
    },
    {
      denied: options.denied,
      realAudio: options.realAudio,
      permissionDelay: options.permissionDelay,
    },
  );
  await page.goto("/");
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toBeVisible();
  return {
    uploads: () => uploads,
    setups: () => setups,
    sends: () => sends,
    sent: () => sent,
  };
}

async function clickMic(page: Page) {
  await page
    .getByRole("button", { name: "Dictate a message", exact: true })
    .click();
}

test("real AudioWorklet streams a synthetic tone without microphone hardware", async ({
  page,
}) => {
  const calls = await fixture(page, { realAudio: true });
  await clickMic(page);
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toHaveValue("Jó reggelt!", { timeout: 10000 });
  await expect(
    page.getByRole("button", { name: "Stop dictation", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Cancel dictation", exact: true })
    .click();
  expect(calls.uploads()).toBeGreaterThan(0);
  expect(calls.sends()).toBe(0);
  expect(
    await page.evaluate(() => (window as any).speechFixture.stopped),
  ).toBeGreaterThan(0);
});

test("words appear while speaking, stabilize without duplicates, and can be undone", async ({
  page,
}) => {
  const calls = await fixture(page);
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await input.fill("My notes:");
  expect(
    await page.evaluate(() => (window as any).speechFixture.requests),
  ).toBe(0);
  await clickMic(page);
  await expect(
    page.getByRole("button", { name: "Stop dictation", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as any).speechFixture.requests),
  ).toBe(1);
  await page.evaluate(() => (window as any).speechFixture.emit());
  await expect(input).toHaveValue("My notes: Jó reggelt!");
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeEnabled();
  await page.evaluate(() => (window as any).speechFixture.emit());
  await expect(input).toHaveValue("My notes: Jó reggelt! Hogy vagy ma?");
  await page
    .getByRole("button", { name: "Stop dictation", exact: true })
    .click();
  await expect(input).toHaveValue("My notes: Jó reggelt! Hogy vagy ma?");
  await expect(input).toBeFocused();
  expect(calls.uploads()).toBe(3);
  expect(calls.sends()).toBe(0);
  expect(
    await page.evaluate(() => (window as any).speechFixture.stopped),
  ).toBeGreaterThan(0);
  await page
    .getByRole("button", { name: "Undo dictation", exact: true })
    .click();
  await expect(input).toHaveValue("My notes:");
});

test("first use offers explicit setup, settings remember microphone visibility", async ({
  page,
}) => {
  const calls = await fixture(page, { ready: false });
  await clickMic(page);
  const setup = page.getByRole("dialog", { name: "Voice dictation setup" });
  expect(calls.setups()).toBe(0);
  await setup.getByRole("button", { name: /Set up dictation/ }).click();
  await expect(
    setup.getByText("Ready · automatic language detection"),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "App settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  const pin = settings.getByRole("checkbox", { name: "Enable microphone" });
  await expect(pin).toBeChecked();
  await pin.uncheck();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Dictate a message", exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as any).speechFixture.requests),
  ).toBe(0);
});

test("denied permission retains draft and reports inline", async ({ page }) => {
  const calls = await fixture(page, { denied: true });
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Keep this");
  await clickMic(page);
  await expect(page.locator(".dictation-feedback")).toContainText(
    "Microphone access was denied",
  );
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toHaveValue("Keep this");
  expect(calls.uploads()).toBe(0);
});

test("cancel stops capture and prevents late transcription from changing drafts", async ({
  page,
}) => {
  const calls = await fixture(page, { delayed: true });
  await clickMic(page);
  await page
    .getByRole("button", { name: "Cancel dictation", exact: true })
    .click();
  expect(calls.uploads()).toBe(0);
  await clickMic(page);
  await expect(
    page.getByRole("button", { name: "Stop dictation", exact: true }),
  ).toBeVisible();
  await page.evaluate(() => (window as any).speechFixture.emit());
  await page
    .getByRole("button", { name: "Stop dictation", exact: true })
    .click();
  await expect.poll(calls.uploads).toBe(1);
  await page
    .getByRole("button", { name: "Cancel dictation", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Still my draft");
  await page.waitForTimeout(1700);
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toHaveValue("Still my draft");
});

test("typing cancels live recognition and late results cannot replace manual edits", async ({
  page,
}) => {
  const calls = await fixture(page, { delayed: true });
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await input.fill("Original");
  await page.keyboard.press("Control+Shift+Space");
  await expect(
    page.getByRole("button", { name: "Stop dictation", exact: true }),
  ).toBeVisible();
  await page.evaluate(() => (window as any).speechFixture.emit());
  await expect.poll(calls.uploads).toBe(1);
  await input.fill("My manual correction");
  await expect(
    page.getByRole("button", { name: "Dictate a message", exact: true }),
  ).toBeVisible();
  await page.waitForTimeout(1700);
  await expect(input).toHaveValue("My manual correction");
  expect(calls.sends()).toBe(0);
  expect(
    await page.evaluate(() => (window as any).speechFixture.stopped),
  ).toBeGreaterThan(0);
});

for (const action of ["button", "Enter"]) {
  test(`sending with ${action} stops capture, waits for final words and sends once`, async ({
    page,
  }) => {
    const calls = await fixture(page, { delayed: true });
    const input = page.getByRole("textbox", { name: "Message", exact: true });
    await input.fill("My notes:");
    await clickMic(page);
    await expect(
      page.getByRole("button", { name: "Stop dictation", exact: true }),
    ).toBeVisible();
    await page.evaluate(() => (window as any).speechFixture.emit());
    await expect(input).toHaveValue("My notes: Jó reggelt!");
    await page.evaluate(() => (window as any).speechFixture.emit());
    if (action === "button")
      await page
        .getByRole("button", { name: "Send message", exact: true })
        .click();
    else await input.press("Enter");
    await expect
      .poll(() => page.evaluate(() => (window as any).speechFixture.stopped))
      .toBeGreaterThan(0);
    expect(calls.sends()).toBe(0);
    await expect(
      page.getByRole("button", { name: "Send message", exact: true }),
    ).toBeDisabled();
    await page.locator(".chat-composer").dispatchEvent("submit");
    await expect
      .poll(calls.sent)
      .toEqual(["My notes: Jó reggelt! Hogy vagy ma?"]);
    await expect(input).toHaveValue("");
    await expect(
      page.getByRole("button", { name: "Stop dictation", exact: true }),
    ).toHaveCount(0);
    expect(calls.sends()).toBe(1);
  });
}

test("send works before the first transcript and during a pending microphone request", async ({
  page,
}) => {
  const calls = await fixture(page, { permissionDelay: 800 });
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await input.fill("Already typed");
  await clickMic(page);
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect.poll(calls.sent).toEqual(["Already typed"]);
  await expect
    .poll(() => page.evaluate(() => (window as any).speechFixture.stopped))
    .toBeGreaterThan(0);
  expect(calls.uploads()).toBe(0);

  await clickMic(page);
  await expect(
    page.getByRole("button", { name: "Stop dictation", exact: true }),
  ).toBeVisible();
  await expect(input).toHaveValue("");
  await page.evaluate(() => (window as any).speechFixture.emit(0.25));
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect
    .poll(calls.sent)
    .toEqual(["Already typed", "Jó reggelt! Hogy vagy ma?"]);
});

test("failed final recognition keeps the draft and never submits partial text", async ({
  page,
}) => {
  const calls = await fixture(page, { finalFailure: true });
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await clickMic(page);
  await expect(
    page.getByRole("button", { name: "Stop dictation", exact: true }),
  ).toBeVisible();
  await page.evaluate(() => (window as any).speechFixture.emit());
  await expect(input).toHaveValue("Jó reggelt!");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator(".dictation-feedback")).toContainText(
    "Recognition failed",
  );
  await expect(input).toHaveValue("Jó reggelt!");
  await expect(input).toBeEnabled();
  expect(calls.sends()).toBe(0);
});

for (const action of ["cancel", "navigate"]) {
  test(`${action} during send finalization cancels the pending send`, async ({
    page,
  }) => {
    const calls = await fixture(page, { delayed: true });
    const input = page.getByRole("textbox", { name: "Message", exact: true });
    await clickMic(page);
    await expect(
      page.getByRole("button", { name: "Stop dictation", exact: true }),
    ).toBeVisible();
    await page.evaluate(() => (window as any).speechFixture.emit());
    await expect(input).toHaveValue("Jó reggelt!");
    await page
      .getByRole("button", { name: "Send message", exact: true })
      .click();
    if (action === "cancel")
      await page
        .getByRole("button", { name: "Cancel dictation", exact: true })
        .click();
    else {
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("button", { name: "Projects", exact: true })
        .click();
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("button", { name: "Chat", exact: true })
        .click();
    }
    await expect(input).toBeEnabled();
    await page.waitForTimeout(1700);
    await expect(input).toHaveValue("Jó reggelt!");
    expect(calls.sends()).toBe(0);
  });
}

test("simple microphone settings remember the device and stop capture when disabled", async ({
  page,
}) => {
  const calls = await fixture(page);
  await page.getByRole("button", { name: "App settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect(
    settings
      .getByRole("region", { name: "Microphone", exact: true })
      .getByRole("checkbox"),
  ).toHaveCount(1);
  await expect(settings.getByRole("searchbox")).toHaveCount(0);
  await expect(
    settings.getByText("Vocabulary hints", { exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as any).speechFixture.requests),
  ).toBe(0);
  const devices = settings.getByRole("combobox", {
    name: "Microphone device",
    exact: true,
  });
  await devices.click();
  await page.getByRole("option", { name: "USB headset", exact: true }).click();
  expect(calls.uploads()).toBe(0);
  expect(
    await page.evaluate(() => (window as any).speechFixture.stopped),
  ).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await page.reload();
  await clickMic(page);
  await expect(
    page.getByRole("button", { name: "Stop dictation", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as any).speechFixture.constraints.audio.deviceId,
    ),
  ).toEqual({ exact: "headset" });
  await page.getByRole("button", { name: "App settings", exact: true }).click();
  await settings.getByRole("checkbox", { name: "Enable microphone" }).uncheck();
  await expect(devices).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => (window as any).speechFixture.stopped))
    .toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Dictate a message", exact: true }),
  ).toHaveCount(0);
  expect(calls.sends()).toBe(0);
});

test("closing settings releases a late device permission grant without recording", async ({
  page,
}) => {
  const calls = await fixture(page, { permissionDelay: 800 });
  await page.getByRole("button", { name: "App settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings
    .getByRole("combobox", { name: "Microphone device", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).speechFixture.requests))
    .toBe(1);
  await settings
    .getByRole("button", { name: "Close dialog", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).speechFixture.stopped))
    .toBe(1);
  expect(calls.uploads()).toBe(0);
  expect(calls.sends()).toBe(0);
});

test("unplugged selection stays explicit and never silently uses another microphone", async ({
  page,
}) => {
  await fixture(page);
  await page.getByRole("button", { name: "App settings", exact: true }).click();
  const devices = page.getByRole("combobox", {
    name: "Microphone device",
    exact: true,
  });
  await devices.click();
  await page.getByRole("option", { name: "USB headset", exact: true }).click();
  await page.evaluate(() => {
    (window as any).speechFixture.devices = [
      { deviceId: "desk", kind: "audioinput", label: "Desk microphone" },
    ];
    navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
  });
  await expect(devices).toContainText("Unavailable");
  await page
    .getByRole("dialog", { name: "Settings", exact: true })
    .getByRole("button", { name: "Close dialog", exact: true })
    .click();
  await clickMic(page);
  await expect(page.locator(".dictation-feedback")).toContainText(
    "Selected microphone is unavailable",
  );
  expect(
    await page.evaluate(() => (window as any).speechFixture.requests),
  ).toBe(2);
});

test("microphone controls remain accessible in both themes at 320px", async ({
  page,
}) => {
  await fixture(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 800 });
  for (const theme of ["dark", "light"]) {
    await page.evaluate(
      (value) => (document.documentElement.dataset.theme = value),
      theme,
    );
    await expect(
      page.getByRole("button", { name: "Dictate a message", exact: true }),
    ).toBeInViewport();
    const audit = await new AxeBuilder({ page })
      .include(".chat-compose-area")
      .withRules([
        "color-contrast",
        "button-name",
        "label",
        "aria-valid-attr-value",
      ])
      .analyze();
    expect(audit.violations).toEqual([]);
  }
  await clickMic(page);
  await expect(
    page.getByRole("button", { name: "Stop dictation", exact: true }),
  ).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "Cancel dictation", exact: true }),
  ).toBeInViewport();
  await page.screenshot({
    path: "../artifacts/dictation/direct-mic-mobile.png",
  });
});
