const test = require("node:test");
const assert = require("node:assert");
const { normalize, accepts } = require("../js/core/answers.js");

test("normalize", () => {
  assert.strictEqual(normalize("  Don\u2019t   they? "), "don't they");
  assert.strictEqual(normalize("Vital."), "vital");
  assert.strictEqual(normalize("Set  Apart"), "set apart");
  assert.strictEqual(normalize("nation\u2018s colours"), "nation's colours");
});

test("accepts", () => {
  assert.strictEqual(accepts("Thanksgiving", ["Thanksgiving Day", "Thanksgiving"]), true);
  assert.strictEqual(accepts("", ["x"]), false);
  assert.strictEqual(accepts("gowns", ["gown"]), false);
});
