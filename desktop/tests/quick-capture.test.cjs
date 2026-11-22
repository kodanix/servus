const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { QuickCapture, DEFAULT_CAPTURE } = require("../src/quick-capture.cjs");
const { Preferences } = require("../src/preferences.cjs");

function harness() {
  const bound = new Map();
  const unavailable = new Set();
  const opened = [];
  const preferences = {
    value: { quickCapture: { ...DEFAULT_CAPTURE } },
    async setQuickCapture(value) {
      this.value.quickCapture = value;
    },
  };
  const capture = new QuickCapture({
    shortcuts: {
      register: (key, callback) => {
        if (unavailable.has(key)) return false;
        bound.set(key, callback);
        return true;
      },
      unregister: (key) => bound.delete(key),
    },
    preferences,
    publish() {},
    openChat: (sequence) => opened.push(sequence),
  });
  return { capture, preferences, bound, unavailable, opened };
}

test("quick capture is opt-in, opens Chat once per shortcut, and releases its registration", async () => {
  const h = harness();
  h.capture.restore();
  assert.equal(h.bound.size, 0);
  await h.capture.configure({ ...DEFAULT_CAPTURE, enabled: true });
  h.bound.get(DEFAULT_CAPTURE.accelerator)();
  assert.equal(h.opened.length, 1);
  assert.ok(h.opened[0] > 0);
  await h.capture.configure(DEFAULT_CAPTURE);
  assert.equal(h.bound.size, 0);
  assert.equal(h.capture.status().enabled, false);
  h.capture.close();
});

test("shortcut collisions and persistence failures preserve the previous working shortcut", async () => {
  const h = harness();
  await h.capture.configure({ ...DEFAULT_CAPTURE, enabled: true });
  h.unavailable.add("CommandOrControl+Shift+S");
  await assert.rejects(
    h.capture.configure({
      enabled: true,
      accelerator: "CommandOrControl+Shift+S",
    }),
    /unavailable/,
  );
  assert.equal(h.bound.size, 1);
  assert.ok(h.bound.has(DEFAULT_CAPTURE.accelerator));
  h.preferences.setQuickCapture = async () => {
    throw new Error("Disk full");
  };
  await assert.rejects(
    h.capture.configure({
      enabled: true,
      accelerator: "CommandOrControl+Alt+J",
    }),
    /Disk full/,
  );
  assert.equal(h.bound.size, 1);
  assert.equal(h.capture.status().accelerator, DEFAULT_CAPTURE.accelerator);
  h.capture.close();
  assert.equal(h.bound.size, 0);
});

test("invalid IPC settings are rejected without registration or persistence", () => {
  const h = harness();
  for (const value of [
    null,
    [],
    { enabled: "true", accelerator: DEFAULT_CAPTURE.accelerator },
    { enabled: true, accelerator: "A" },
    { ...DEFAULT_CAPTURE, command: "arbitrary" },
  ]) {
    assert.throws(() => h.capture.configure(value), /supported/);
  }
  assert.equal(h.bound.size, 0);
});

test("saved shortcuts survive restart alongside automatic update preferences", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "servus-capture-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const preferences = new Preferences(directory);
  await preferences.load();
  await Promise.all([
    preferences.setQuickCapture({
      enabled: true,
      accelerator: "CommandOrControl+Alt+J",
    }),
    preferences.setAutomatic(false),
  ]);
  const restored = await new Preferences(directory).load();
  assert.equal(restored.automaticUpdates, false);
  assert.deepEqual(restored.quickCapture, {
    enabled: true,
    accelerator: "CommandOrControl+Alt+J",
  });
  await fs.writeFile(preferences.file, "null");
  assert.deepEqual(
    (await new Preferences(directory).load()).quickCapture,
    DEFAULT_CAPTURE,
  );
});
