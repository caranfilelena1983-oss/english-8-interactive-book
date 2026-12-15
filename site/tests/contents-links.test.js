// Pure helper of the clickable printed contents (no DOM needed).
// Run: node --test site/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { linksForPage } = require('../js/reader/contents-links.js');

const L = (page, y, target) => ({ page, rect: [0.1, y, 0.9, y + 0.05], target, label: 't' + target });

test('linksForPage keeps only that page, top to bottom', () => {
  const links = [L(4, 0.5, 60), L(3, 0.3, 9), L(3, 0.1, 6), L(5, 0.2, 82)];
  assert.deepEqual(linksForPage(links, 3).map((l) => l.target), [6, 9]);
  assert.deepEqual(linksForPage(links, 5).map((l) => l.target), [82]);
});

test('linksForPage tolerates missing data and malformed entries', () => {
  assert.deepEqual(linksForPage(undefined, 3), []);
  assert.deepEqual(linksForPage([{ page: 3 }, null], 3), []);
  assert.deepEqual(linksForPage([L(3, 0.1, 6)], 99), []);
});
