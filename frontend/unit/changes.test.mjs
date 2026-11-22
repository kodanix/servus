import assert from "node:assert/strict";
import test from "node:test";
import { loadSource } from "./load-source.mjs";

test("change feed shares its connection, exposes disconnects and resets after reconnect", async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "EventSource");
  const connections = [];
  class FakeSource {
    constructor(url) {
      this.url = url;
      connections.push(this);
    }
    close() {
      this.closed = true;
    }
    receive(value) {
      this.onmessage({ data: JSON.stringify(value) });
    }
  }
  Object.defineProperty(globalThis, "EventSource", {
    value: FakeSource,
    writable: true,
    configurable: true,
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "EventSource", original);
    else delete globalThis.EventSource;
  });
  const { subscribeChanges, changed } = loadSource("shared/api/changes.ts");
  const events = [];
  const stop = subscribeChanges((event) => events.push(event));
  const stopOther = subscribeChanges(() => {});
  t.after(() => {
    stop();
    stopOther();
  });
  assert.equal(connections.length, 1);
  connections[0].receive({
    version: 1,
    reset: false,
    records: [["chat", "one"]],
  });
  connections[0].onerror();
  assert.equal(events.at(-1).connected, false);
  assert.equal(changed(events.at(-1), ["chat"]), false);
  connections[0].receive({ version: 2, reset: true, records: [] });
  await new Promise((resolve) => setTimeout(resolve, 130));
  assert.equal(events.at(-1).connected, true);
  assert.equal(changed(events.at(-1), ["chat"]), true);
  stop();
  assert.ok(!connections[0].closed);
  stopOther();
  assert.ok(connections[0].closed);
});
