const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");

test("desktop bridge exposes a folder picker and payload-only quick capture subscription", async () => {
  let bridge;
  const handlers = new Map(),
    calls = [];
  runInNewContext(readFileSync(require.resolve("../src/preload.cjs"), "utf8"), {
    require: (name) => {
      assert.equal(name, "electron");
      return {
        contextBridge: {
          exposeInMainWorld: (name, value) => {
            assert.equal(name, "servusDesktop");
            bridge = value;
          },
        },
        ipcRenderer: {
          invoke: async (name, value) => {
            calls.push([name, value]);
            return null;
          },
          on: (name, callback) => handlers.set(name, callback),
          removeListener: (name) => handlers.delete(name),
        },
      };
    },
  });
  assert.ok(Object.isFrozen(bridge));
  assert.equal(await bridge.chooseFolder(), null);
  assert.equal(calls[0][0], "servus:choose-folder");
  let received;
  const unsubscribe = bridge.onQuickCapture((...args) => {
    received = args;
  });
  handlers.get("servus:quick-capture")({ sender: "must remain private" }, 42);
  assert.deepEqual(received, [42]);
  unsubscribe();
  assert.equal(handlers.has("servus:quick-capture"), false);
});
