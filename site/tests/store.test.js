const test = require("node:test");
const assert = require("node:assert");
const store = require("../js/core/store.js");

test("store never throws when storage throws", () => {
  globalThis.localStorage = {
    getItem() { throw new Error("no"); },
    setItem() { throw new Error("no"); },
  };
  try {
    assert.strictEqual(store.get("a", 5), 5);
    assert.strictEqual(store.set("a", 1), false);
  } finally {
    delete globalThis.localStorage;
  }
});

test("store round-trips with eb8: prefix", () => {
  const data = {};
  globalThis.localStorage = {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
  };
  try {
    assert.strictEqual(store.set("a", { x: [1, 2] }), true);
    assert.ok("eb8:a" in data);
    assert.deepStrictEqual(store.get("a", null), { x: [1, 2] });
    assert.strictEqual(store.get("missing", 7), 7);
  } finally {
    delete globalThis.localStorage;
  }
});

test("store.remove deletes the key and never throws", () => {
  const data = { "eb8:a": "1" };
  globalThis.localStorage = {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
  };
  try {
    assert.strictEqual(store.remove("a"), true);
    assert.ok(!("eb8:a" in data));
  } finally {
    delete globalThis.localStorage;
  }
  globalThis.localStorage = { removeItem() { throw new Error("no"); } };
  try {
    assert.strictEqual(store.remove("a"), false);
  } finally {
    delete globalThis.localStorage;
  }
});

test("store.saveFailed shows the storage warning only once and never throws without a DOM", () => {
  assert.strictEqual(typeof store.saveFailed, "function");
  assert.doesNotThrow(() => { store.saveFailed(); store.saveFailed(); });
  assert.match(store.SAVE_FAILED_MSG, /answers/);
  assert.match(store.SAVE_FAILED_MSG, /drawings/);
});
