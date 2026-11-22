import assert from "node:assert/strict";
import test from "node:test";
import { loadSource } from "./load-source.mjs";

// Exercise the production resource without a React renderer or a running server.
const { createResource } = loadSource("shared/api/resource.ts");

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function browserClock(t) {
  const originals = new Map(
    [
      "document",
      "setInterval",
      "clearInterval",
      "setTimeout",
      "clearTimeout",
    ].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
  );
  let id = 0;
  const intervals = new Map(),
    timeouts = new Map(),
    events = new Map();
  const document = {
    hidden: false,
    addEventListener(name, listener) {
      if (!events.has(name)) events.set(name, new Set());
      events.get(name).add(listener);
    },
    removeEventListener(name, listener) {
      events.get(name)?.delete(listener);
    },
  };
  Object.assign(globalThis, {
    document,
    setInterval: (callback) => {
      intervals.set(++id, callback);
      return id;
    },
    clearInterval: (timer) => intervals.delete(timer),
    setTimeout: (callback) => {
      timeouts.set(++id, callback);
      return id;
    },
    clearTimeout: (timer) => timeouts.delete(timer),
  });
  t.after(() => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  return {
    intervals,
    events,
    document,
    release() {
      for (const [timer, callback] of [...timeouts]) {
        timeouts.delete(timer);
        callback();
      }
    },
    tick() {
      for (const callback of [...intervals.values()]) callback();
    },
  };
}

test("mounted consumers share one request and polling clock", async (t) => {
  const clock = browserClock(t),
    response = deferred();
  let requests = 0,
    signal;
  const resource = createResource(
    (nextSignal) => {
      requests++;
      signal = nextSignal;
      return response.promise;
    },
    [],
    1000,
  );
  const firstValues = [],
    secondValues = [];
  const first = resource.subscribe(() =>
    firstValues.push(resource.getSnapshot().data),
  );
  const second = resource.subscribe(() =>
    secondValues.push(resource.getSnapshot().data),
  );
  const pending = resource.refresh();
  assert.equal(pending, resource.refresh());
  clock.tick();
  assert.equal(requests, 1);
  assert.equal(clock.intervals.size, 1);

  first();
  clock.release();
  assert.equal(
    signal.aborted,
    false,
    "one consumer must not abort another's request",
  );
  response.resolve(["download finished"]);
  await pending;
  assert.deepEqual(secondValues.at(-1), ["download finished"]);
  assert.notDeepEqual(firstValues.at(-1), ["download finished"]);
  second();
  clock.release();
  assert.equal(clock.intervals.size, 0);
  assert.equal(clock.events.get("visibilitychange").size, 0);
});

test("a committed mutation replacement cannot be overwritten by an old response", async (t) => {
  browserClock(t);
  const old = deferred(),
    fresh = deferred(),
    signals = [];
  const resource = createResource(
    (signal) => {
      signals.push(signal);
      // Intentionally ignore abort, as a response may already be queued for delivery.
      return signals.length === 1 ? old.promise : fresh.promise;
    },
    ["before mutation"],
    1000,
  );
  const pending = resource.refresh();
  resource.replace(["after mutation"]);
  assert.equal(signals[0].aborted, true);
  old.resolve(["stale server response"]);
  await pending;
  assert.deepEqual(resource.getSnapshot(), {
    data: ["after mutation"],
    error: null,
    loading: false,
  });

  const revalidated = resource.refresh();
  fresh.resolve(["confirmed mutation"]);
  await revalidated;
  assert.deepEqual(resource.getSnapshot().data, ["confirmed mutation"]);
});

test("failed refresh retains useful data and a later success clears its error", async (t) => {
  browserClock(t);
  const failed = deferred(),
    recovered = deferred();
  let requests = 0;
  const resource = createResource(
    () => (++requests === 1 ? failed.promise : recovered.promise),
    ["last known result"],
    1000,
  );
  const rejected = assert.rejects(resource.refresh(), /connection lost/);
  failed.reject(new Error("connection lost"));
  await rejected;
  assert.deepEqual(resource.getSnapshot(), {
    data: ["last known result"],
    error: "connection lost",
    loading: false,
  });
  const pending = resource.refresh();
  recovered.resolve(["new result"]);
  await pending;
  assert.deepEqual(resource.getSnapshot(), {
    data: ["new result"],
    error: null,
    loading: false,
  });
});

test("quick remount reuses work; final unmount aborts and ignores its late result", async (t) => {
  const clock = browserClock(t),
    old = deferred(),
    next = deferred(),
    signals = [];
  const resource = createResource(
    (signal) => {
      signals.push(signal);
      return signals.length === 1 ? old.promise : next.promise;
    },
    [],
    1000,
  );
  const first = resource.subscribe(() => {});
  const abandoned = resource.refresh();
  first();
  const second = resource.subscribe(() => {});
  clock.release();
  assert.equal(signals.length, 1);
  assert.equal(signals[0].aborted, false);
  assert.equal(clock.intervals.size, 1);

  second();
  clock.release();
  assert.equal(signals[0].aborted, true);
  assert.equal(clock.intervals.size, 0);
  assert.equal(resource.getSnapshot().loading, false);
  old.resolve(["late result with no consumers"]);
  await abandoned;
  assert.deepEqual(resource.getSnapshot().data, []);

  const third = resource.subscribe(() => {});
  const pending = resource.refresh();
  assert.equal(signals.length, 2);
  next.resolve(["fresh after returning"]);
  await pending;
  assert.deepEqual(resource.getSnapshot().data, ["fresh after returning"]);
  third();
  clock.release();
});

test("hidden pages pause automatic requests and visibility resumes them", async (t) => {
  const clock = browserClock(t);
  clock.document.hidden = true;
  let requests = 0;
  const resource = createResource(async () => ++requests, 0, 1000);
  const unsubscribe = resource.subscribe(() => {});
  clock.tick();
  assert.equal(requests, 0);
  clock.document.hidden = false;
  for (const listener of clock.events.get("visibilitychange")) listener();
  await resource.refresh();
  assert.equal(requests, 1);
  assert.equal(resource.getSnapshot().data, 1);
  unsubscribe();
  clock.release();
});
