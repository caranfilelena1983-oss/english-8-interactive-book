// Pure parts (score / reveal / clearWrong / initialState / move) of the "order" activity type.
// Run: node --test site/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

require('../js/activities/types/kit.js');
const order = require('../js/activities/types/order.js');

const act = {
  type: 'order',
  items: [
    { pieces: ['meaningful', 'Put', 'words'], answer: [1, 2, 0], join: ' ' },
    { pieces: ['B', 'A', 'C', 'D'], answer: [1, 0, 2, 3], accept: [[1, 0, 3, 2]], join: '\n' }
  ]
};

test('order registers on EB.activityTypes with the full contract', () => {
  assert.equal(globalThis.EB.activityTypes.order, order);
  assert.equal(order.scorable, true);
  for (const fn of ['render', 'score', 'reveal', 'clearWrong', 'initialState']) {
    assert.equal(typeof order[fn], 'function', fn);
  }
});

test('order: initialState is the pieces as given (identity) per item', () => {
  assert.deepEqual(order.initialState(act), { order: [[0, 1, 2], [0, 1, 2, 3]] });
  assert.deepEqual(order.initialState({ type: 'order' }), { order: [] });
});

test('order: correct iff the order equals answer or one of accept', () => {
  assert.deepEqual(order.score(act, { order: [[1, 2, 0], [1, 0, 2, 3]] }), [true, true]);
  assert.deepEqual(order.score(act, { order: [[1, 0, 2], [1, 0, 3, 2]] }), [false, true], 'accept');
  assert.deepEqual(order.score(act, { order: [[2, 1, 0], [0, 1, 2, 3]] }), [false, false]);
});

test('order: blank, partial or broken state falls back to the initial order, never throws', () => {
  assert.deepEqual(order.score(act, {}), [false, false]);
  assert.deepEqual(order.score(act, order.initialState(act)), [false, false]);
  assert.deepEqual(order.score(act, { order: [[1, 2, 0]] }), [true, false]);
  assert.deepEqual(order.score(act, { order: [[1, 1, 0], 'x'] }), [false, false], 'not a permutation');
  assert.deepEqual(order.reveal(act, { order: [[2, 9, 0]] }, 1).order[0], [0, 1, 2], 'broken row reset');
});

test('order: reveal(i) puts that item in the answer order and does not mutate', () => {
  const s = { order: [[0, 1, 2], [3, 2, 1, 0]] };
  const r = order.reveal(act, s, 1);
  assert.deepEqual(r.order, [[0, 1, 2], [1, 0, 2, 3]]);
  assert.deepEqual(s.order, [[0, 1, 2], [3, 2, 1, 0]]);
  assert.deepEqual(order.reveal(act, s, 5).order, s.order);
  let all = {};
  for (let i = 0; i < 2; i++) all = order.reveal(act, all, i);
  assert.deepEqual(order.score(act, all), [true, true]);
});

test('order: clearWrong resets wrong items to the initial order', () => {
  const s = { order: [[1, 2, 0], [3, 2, 1, 0]] };
  const results = order.score(act, s);
  assert.deepEqual(results, [true, false]);
  assert.deepEqual(order.clearWrong(act, s, results).order, [[1, 2, 0], [0, 1, 2, 3]]);
  assert.deepEqual(order.clearWrong(act, s, null).order, [[0, 1, 2], [0, 1, 2, 3]]);
  assert.deepEqual(s.order, [[1, 2, 0], [3, 2, 1, 0]], 'clearWrong must not mutate');
});

test('order: move(item, from, to) moves one piece and shifts the others', () => {
  const s = order.initialState(act);
  assert.deepEqual(order.move(act, s, 1, 0, 2).order[1], [1, 2, 0, 3]);
  assert.deepEqual(order.move(act, s, 1, 3, 0).order[1], [3, 0, 1, 2]);
  assert.deepEqual(order.move(act, s, 0, 0, 9).order[0], [1, 2, 0], 'to is clamped');
  assert.deepEqual(order.move(act, s, 0, 1, 1).order[0], [0, 1, 2]);
  assert.deepEqual(s.order, [[0, 1, 2], [0, 1, 2, 3]], 'move must not mutate');
});

test('order: state survives a JSON round-trip', () => {
  const s = order.reveal(act, order.initialState(act), 0);
  const back = JSON.parse(JSON.stringify(s));
  assert.deepEqual(back, s);
  assert.deepEqual(order.score(act, back), [true, false]);
});
