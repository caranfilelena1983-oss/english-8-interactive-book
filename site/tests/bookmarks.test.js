'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const B = require('../js/reader/bookmarks.js');

test('herePage: the first printed page of the view; the title page alone has none', () => {
  assert.equal(B.herePage([6, 7]), 6);
  assert.equal(B.herePage(['title-a', 'title-b']), null);
  assert.equal(B.herePage(['title', 1]), 1);
  assert.equal(B.herePage([]), null);
});

test('hereRow: no toggle row without a printed page', () => {
  assert.equal(B.hereRow([], B.herePage(['title-a'])), null);
  assert.deepEqual(B.hereRow([6], 6), { page: 6, on: true, text: 'Remove bookmark on p. 6' });
});
