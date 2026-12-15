// Pure parts (score / reveal / clearWrong / initialState / place) of the "sort" activity type.
// Run: node --test site/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

require('../js/activities/types/kit.js');
const sort = require('../js/activities/types/sort.js');

const act = {
  type: 'sort',
  columns: ['Countable', 'Uncountable'],
  words: ['rice', 'apple', 'water', 'chair'],
  answers: [1, 0, 1, 0]
};

test('sort registers on EB.activityTypes with the full contract', () => {
  assert.equal(globalThis.EB.activityTypes.sort, sort);
  assert.equal(sort.scorable, true);
  for (const fn of ['render', 'score', 'reveal', 'clearWrong', 'initialState']) {
    assert.equal(typeof sort[fn], 'function', fn);
  }
});

test('sort: initialState has every word in the bank (null)', () => {
  assert.deepEqual(sort.initialState(act), { placed: [null, null, null, null] });
  assert.deepEqual(sort.initialState({ type: 'sort' }), { placed: [] });
});

test('sort: one unit per word, correct iff placed in its column', () => {
  assert.deepEqual(sort.score(act, { placed: [1, 0, 1, 0] }), [true, true, true, true]);
  assert.deepEqual(sort.score(act, { placed: [0, 0, null, 1] }), [false, true, false, false]);
});

test('sort: blank, partial or junk state scores false, never throws', () => {
  assert.deepEqual(sort.score(act, {}), [false, false, false, false]);
  assert.deepEqual(sort.score(act, { placed: [1] }), [true, false, false, false]);
  assert.deepEqual(sort.score(act, { placed: [7, '0', -1, 0] }), [false, false, false, true]);
  assert.deepEqual(sort.initialState(act).placed, sort.clearWrong(act, { placed: [7, 7, 7, 7] }, null).placed);
});

test('sort: reveal(i) places that word in its column and does not mutate', () => {
  const s = { placed: [0, null, null, null] };
  const r = sort.reveal(act, s, 0);
  assert.deepEqual(r.placed, [1, null, null, null]);
  assert.deepEqual(s.placed, [0, null, null, null]);
  assert.deepEqual(sort.reveal(act, s, 9).placed, [0, null, null, null]);
  let all = {};
  for (let i = 0; i < 4; i++) all = sort.reveal(act, all, i);
  assert.deepEqual(all.placed, [1, 0, 1, 0]);
});

test('sort: clearWrong sends wrong words back to the bank', () => {
  const s = { placed: [1, 1, null, 0] };
  const results = sort.score(act, s);
  assert.deepEqual(results, [true, false, false, true]);
  assert.deepEqual(sort.clearWrong(act, s, results).placed, [1, null, null, 0]);
  assert.deepEqual(s.placed, [1, 1, null, 0], 'clearWrong must not mutate');
});

test('sort: place(word, column|null) moves one word', () => {
  const s = sort.initialState(act);
  assert.deepEqual(sort.place(act, s, 2, 1).placed, [null, null, 1, null]);
  assert.deepEqual(sort.place(act, { placed: [0, 0, 0, 0] }, 1, null).placed, [0, null, 0, 0]);
  assert.deepEqual(sort.place(act, s, 2, 5).placed, [null, null, null, null], 'bad column = bank');
  assert.deepEqual(s.placed, [null, null, null, null]);
});

test('sort: state survives a JSON round-trip', () => {
  const s = sort.reveal(act, sort.initialState(act), 2);
  const back = JSON.parse(JSON.stringify(s));
  assert.deepEqual(back, s);
  assert.deepEqual(sort.score(act, back), [false, false, true, false]);
});
