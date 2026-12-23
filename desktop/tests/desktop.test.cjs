const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { generateKeyPairSync, sign, createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { validateManifest, DOMAIN } = require("../src/release-manifest.cjs");
const { Updates } = require("../src/updates.cjs");
const { Preferences } = require("../src/preferences.cjs");
const {
  externalLink,
  trustedFrame,
  dataRoot,
  clipboardWrite,
} = require("../src/paths.cjs");

const keys = generateKeyPairSync("ed25519");
function manifest(patch = {}) {
  const value = {
    schema: 1,
    repository: "kodanix/Servus",
    version: "0.20.0",
    platform: "win32",
    arch: "x64",
    files: [
      {
        name: "Servus-0.20.0-win-x64.exe",
        size: 42,
        sha512: createHash("sha512").update("fixture").digest("base64"),
      },
    ],
    ...patch,
  };
  const payload = JSON.stringify(value);
  return {
    payload,
    signature: sign(
      null,
      Buffer.from(DOMAIN + payload),
      keys.privateKey,
    ).toString("base64"),
  };
}
test("update manifest authenticates platform, identity and artifacts", () => {
  const good = manifest();
  assert.equal(
    validateManifest(good, keys.publicKey, "win32", "x64").version,
    "0.20.0",
  );
  assert.throws(
    () =>
      validateManifest(
        { ...good, payload: good.payload.replace("0.20.0", "9.0.0") },
        keys.publicKey,
        "win32",
        "x64",
      ),
    /signature/,
  );
  assert.throws(
    () =>
      validateManifest(
        good,
        generateKeyPairSync("ed25519").publicKey,
        "win32",
        "x64",
      ),
    /signature/,
  );
  for (const patch of [
    { platform: "linux" },
    { repository: "attacker/Servus" },
    { arch: "arm64" },
    { version: "https://evil.test" },
    { files: [{ name: "../payload.exe" }] },
    { files: [] },
  ]) {
    assert.throws(() =>
      validateManifest(manifest(patch), keys.publicKey, "win32", "x64"),
    );
  }
});
function harness(automatic = true) {
  const updater = new EventEmitter();
  let installed = 0,
    downloaded = 0;
  updater.downloadUpdate = async () => {
    downloaded++;
  };
  updater.checkForUpdates = async () => {};
  const installs = [];
  updater.quitAndInstall = (...args) => {
    installed++;
    installs.push(args);
  };
  const preferences = {
    value: { automaticUpdates: automatic },
    setAutomatic: async (enabled) => {
      preferences.value.automaticUpdates = enabled;
    },
  };
  const backend = { prepareUpdate: async () => {} };
  const updates = new Updates({
    updater,
    preferences,
    backend,
    enabled: true,
    publish() {},
    installedVersion: "0.19.0",
    onInstall() {},
  });
  return {
    updater,
    backend,
    updates,
    installed: () => installed,
    installs,
    downloaded: () => downloaded,
  };
}
test("active tasks prevent update installation without losing the download", async () => {
  const h = harness();
  h.updater.emit("update-downloaded", { version: "0.20.0" });
  h.backend.prepareUpdate = async () => {
    throw new Error("Finish active tasks");
  };
  assert.equal(await h.updates.install(), false);
  assert.equal(h.installed(), 0);
  assert.equal(h.updates.state.phase, "ready");
  h.backend.prepareUpdate = async () => {};
  assert.equal(await h.updates.install(), true);
  assert.equal(h.installed(), 1);
  // No installer window; Servus reopens on the new version.
  assert.deepEqual(h.installs[0], [true, true]);
  assert.equal(h.updater.allowDowngrade, false);
  assert.equal(h.updater.autoInstallOnAppQuit, false);
});
test("an update is unpacked before it is offered, and a failure there only makes it slower", async () => {
  for (const failing of [false, true]) {
    const h = harness();
    let finish;
    const files = [];
    h.updates.prepare = (file) => {
      files.push(file);
      return new Promise((resolve, reject) => {
        finish = failing ? () => reject(new Error("disk full")) : resolve;
      });
    };
    h.updater.emit("update-downloaded", {
      version: "0.20.0",
      downloadedFile: "C:/new.exe",
    });
    assert.deepEqual(files, ["C:/new.exe"]);
    assert.equal(h.updates.state.phase, "downloading");
    assert.equal(await h.updates.install(), false);
    finish();
    await new Promise(setImmediate);
    assert.equal(h.updates.state.phase, "ready");
    assert.equal(await h.updates.install(), true);
  }
});
test("only Windows unpacks an update in advance", async () => {
  const { prepareUpdate } = require("../src/prepare-update.cjs");
  await prepareUpdate("/tmp/does-not-exist", "linux");
  await assert.rejects(prepareUpdate("/tmp/does-not-exist", "win32"));
});
test("automatic download is optional and ready updates require explicit idle close", async () => {
  const h = harness(false);
  h.updater.emit("update-available", { version: "0.20.0" });
  assert.equal(h.downloaded(), 0);
  await h.updates.automatic(true);
  assert.equal(h.downloaded(), 1);
  assert.equal(h.installed(), 0);
});
test("preferences survive restart and reject malformed options", async (t) => {
  const folder = await fs.mkdtemp(
    path.join(os.tmpdir(), "servus-preferences-"),
  );
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const p = new Preferences(folder);
  assert.equal((await p.load()).automaticUpdates, true);
  await p.setAutomatic(false);
  await Promise.all([p.setAutomatic(true), p.setAutomatic(false)]);
  assert.equal((await new Preferences(folder).load()).automaticUpdates, false);
  await assert.rejects(() => p.setAutomatic("false"));
});
test("only the trusted main frame may invoke desktop IPC", () => {
  const mainFrame = { url: "servus://app/" };
  const event = { senderFrame: mainFrame, sender: { mainFrame } };
  assert.equal(trustedFrame(event, "servus://app", "servus://startup/"), true);
  assert.equal(
    trustedFrame(
      { ...event, senderFrame: { url: "servus://app/" } },
      "servus://app",
      "servus://startup/",
    ),
    false,
  );
  mainFrame.url = "servus://evil/";
  assert.equal(trustedFrame(event, "servus://app", "servus://startup/"), false);
  assert.equal(externalLink("file:///private"), null);
  assert.equal(externalLink("https://user:secret@example.com"), null);
  assert.equal(
    externalLink("https://github.com/kodanix/Servus"),
    "https://github.com/kodanix/Servus",
  );
  assert.ok(
    dataRoot("linux", { XDG_DATA_HOME: "/tmp/data" }, "/home/example").endsWith(
      "servus",
    ),
  );
});
test("copy is allowed only for Servus; clipboard reading and external permissions stay denied", () => {
  const contents = {};
  assert.equal(
    clipboardWrite(
      "clipboard-sanitized-write",
      contents,
      contents,
      "servus://app/",
    ),
    true,
  );
  assert.equal(
    clipboardWrite("clipboard-read", contents, contents, "servus://app/"),
    false,
  );
  assert.equal(
    clipboardWrite(
      "clipboard-sanitized-write",
      contents,
      contents,
      "https://example.com",
    ),
    false,
  );
  assert.equal(
    clipboardWrite("clipboard-sanitized-write", {}, contents, "servus://app/"),
    false,
  );
});

test("the update window speaks every language of the app", () => {
  const { words } = require("../build/update-window.cjs");
  const lines = words()
    .split("\n")
    .map((line) => line.split("\t"));
  assert.equal(lines.length, 11);
  assert.ok(lines.every((line) => line.length === 3));
  // A text that was never translated would show up as the English one.
  assert.equal(new Set(lines.map((line) => line[1])).size, 11);
});

test("only folders of an earlier update are removed", async () => {
  const { removeUpdateLeftovers } = require("../src/update-leftovers.cjs");
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "servus-left-"));
  const installed = path.join(home, "Desktop", "Servus");
  const local = path.join(home, "Local");
  const make = async (folder, ...names) => {
    await fs.mkdir(folder, { recursive: true });
    for (const name of names) await fs.writeFile(path.join(folder, name), "x");
  };
  await make(installed, "Servus.exe", "resources");
  await make(installed + ".old", "Servus.exe", "resources", "gone.dll");
  await make(installed + ".next", "Servus.exe", "my letter.docx");
  await make(path.join(local, "Programs", ".servus", "old12"), "resources");
  await make(path.join(local, "Programs", ".servus", "next"), "Servus.exe");
  const options = { platform: "win32", local };
  assert.deepEqual(
    await removeUpdateLeftovers(installed, { ...options, platform: "linux" }),
    [],
  );
  assert.equal((await removeUpdateLeftovers(installed, options)).length, 2);
  assert.deepEqual((await fs.readdir(path.join(home, "Desktop"))).sort(), [
    "Servus",
    "Servus.next",
  ]);
  assert.deepEqual(await fs.readdir(path.join(local, "Programs", ".servus")), [
    "next",
  ]);
  await fs.rm(home, { recursive: true });
});
