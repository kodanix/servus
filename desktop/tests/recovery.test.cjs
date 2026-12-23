const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const test = require("node:test");
const { recoverWindow } = require("../src/recovery.cjs");

test("a crashed window comes back, but not in an endless loop", () => {
  const page = new EventEmitter();
  let time = 0;
  let reloads = 0;
  page.isDestroyed = () => false;
  page.reload = () => (reloads += 1);
  recoverWindow(page, () => time);
  page.emit("render-process-gone", {}, { reason: "clean-exit" });
  assert.equal(reloads, 0);
  for (let count = 0; count < 5; count++)
    page.emit("render-process-gone", {}, { reason: "oom" });
  assert.equal(reloads, 3);
  time = 61_000;
  page.emit("render-process-gone", {}, { reason: "crashed" });
  assert.equal(reloads, 4);
});
