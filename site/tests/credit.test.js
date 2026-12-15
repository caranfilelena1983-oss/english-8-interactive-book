'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const credit = require('../js/reader/credit.js');

test('fontSize is 1.05 % of the page width, never below 9 px', () => {
  assert.equal(credit.fontSize(1000), 10.5);
  assert.equal(credit.fontSize(300), 9);
  assert.equal(credit.fontSize(0), 9);
});

// On a two-page spread the lines of facing pages ran into each other across
// the gutter. The line must stay on its own page: centre clamped so the text keeps a 5 % margin
// from both page edges, and the font shrinks when even that is not enough.
test('fit keeps a centred line inside its own page with a 5 % margin', () => {
  // spot near the gutter of a left page: 0.8 of 500 px, text 260 px wide -> pulled left
  const f = credit.fit(0.8, 260, 500);
  assert.equal(f.scale, 1);
  assert.ok(Math.abs(f.x - (500 - 25 - 130) / 500) < 1e-9);
  // spot near the left edge of a right page -> pushed right
  const g = credit.fit(0.1, 260, 500);
  assert.ok(Math.abs(g.x - (25 + 130) / 500) < 1e-9);
  // already inside: unchanged
  assert.equal(credit.fit(0.5, 260, 500).x, 0.5);
});

test('fit shrinks a line that is wider than the page minus margins and centres it', () => {
  const f = credit.fit(0.7, 600, 500);
  assert.ok(Math.abs(f.scale - 450 / 600) < 1e-9);
  assert.equal(f.x, 0.5);
});
