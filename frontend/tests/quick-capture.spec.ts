import { test, expect } from "./fixtures";

test("desktop quick capture keeps the draft, never starts speech, and reports shortcut conflicts", async ({
  page,
}) => {
  await page.route("**/api/onboarding", (route) =>
    route.fulfill({ json: { needs_setup: false } }),
  );
  await page.addInitScript(() => {
    localStorage.setItem("servus.page", "text");
    const state = {
      ready: true,
      version: "0.19.0",
      dataDirectory: "fixture",
      startupError: null,
      update: { phase: "idle", automatic: true, progress: 0, message: "" },
      quickCapture: {
        enabled: false,
        accelerator: "CommandOrControl+Alt+Space",
        registered: false,
        error: "",
        wayland: false,
        sequence: 0,
      },
    };
    const statusListeners = new Set<(value: any) => void>();
    const captureListeners = new Set<(value: number) => void>();
    let requests = 0;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: () => {
        requests++;
        return Promise.reject(new Error("Unexpected microphone"));
      },
    });
    (window as any).captureFixture = {
      fire: () => {
        state.quickCapture.sequence = Date.now();
        captureListeners.forEach((callback) =>
          callback(state.quickCapture.sequence),
        );
      },
      requests: () => requests,
    };
    window.servusDesktop = {
      status: async () => structuredClone(state),
      quickCapture: async (value) => {
        if (value.accelerator === "CommandOrControl+Shift+S")
          throw new Error(
            "This shortcut is unavailable. Another app may use it; choose another shortcut.",
          );
        state.quickCapture = {
          ...state.quickCapture,
          ...value,
          registered: value.enabled,
        };
        statusListeners.forEach((callback) => callback(structuredClone(state)));
        return structuredClone(state);
      },
      onStatus: (callback) => {
        statusListeners.add(callback);
        return () => {
          statusListeners.delete(callback);
        };
      },
      onQuickCapture: (callback) => {
        captureListeners.add(callback);
        return () => {
          captureListeners.delete(callback);
        };
      },
      checkUpdates: async () => structuredClone(state),
      installUpdate: async () => structuredClone(state),
      automaticUpdates: async () => structuredClone(state),
      openData: async () => {},
      openLogs: async () => {},
      chooseFolder: async () => null,
    };
  });
  await page.goto("/");
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await input.fill("Keep my current note.");
  await page.getByRole("button", { name: "App settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect(settings.getByRole("searchbox")).toHaveCount(0);
  const toggle = settings.getByRole("checkbox", {
    name: "Open Chat with a global shortcut",
    exact: true,
  });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(
    settings.getByText("Shortcut is ready.", { exact: true }),
  ).toBeVisible();
  await settings
    .getByRole("combobox", { name: "Quick capture shortcut", exact: true })
    .click();
  await page
    .getByRole("option", { name: "Ctrl / ⌘ + Shift + S", exact: true })
    .click();
  await expect(settings.getByRole("alert")).toContainText(
    "shortcut is unavailable",
  );
  await page.evaluate(() => (window as any).captureFixture.fire());
  await expect(settings).toBeHidden();
  await expect(input).toHaveValue("Keep my current note.");
  await expect(input).toBeFocused();
  expect(
    await page.evaluate(() => (window as any).captureFixture.requests()),
  ).toBe(0);
});
