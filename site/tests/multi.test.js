// Pure parts (score / reveal / clearWrong / initialState / toggle) of the "multi" activity type.
// Run: node --test site/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

require('../js/activities/types/kit.js');
const multi = require('../js/activities/types/multi.js');

const act = {
  type: 'multi',
  items: [
    { q: 'Which are fruit?', options: ['apple', 'chair', 'pear', 'plum'], answers: [0, 2, 3] },
    { q: 'Which is a colour?', options: ['red', 'run'], answers: [0] }
  ]
};

test('multi registers on EB.activityTypes with the full contract', () => {
  assert.equal(globalThis.EB.activityTypes.multi, multi);
  assert.equal(multi.scorable, true);
  for (const fn of ['render', 'score', 'reveal', 'clearWrong', 'initialState']) {
    assert.equal(typeof multi[fn], 'function', fn);
  }
});

test('multi: initialState is an empty pick list per item', () => {
  assert.deepEqual(multi.initialState(act), { picked: [[], []] });
  assert.deepEqual(multi.initialState({ type: 'multi' }), { picked: [] });
});

test('multi: a unit is correct only when the picked set equals the answers exactly', () => {
  assert.deepEqual(multi.score(act, { picked: [[0, 2, 3], [0]] }), [true, true]);
  assert.deepEqual(multi.score(act, { picked: [[3, 0, 2], [0]] }), [true, true], 'order does not matter');
  assert.deepEqual(multi.score(act, { picked: [[0, 2], [0, 1]] }), [false, false], 'missing / extra tick');
  assert.deepEqual(multi.score(act, { picked: [[0, 1, 2, 3], []] }), [false, false]);
});

test('multi: blank, partial or junk state scores false, never throws', () => {
  assert.deepEqual(multi.score(act, {}), [false, false]);
  assert.deepEqual(multi.score(act, { picked: [[0, 2, 3]] }), [true, false]);
  assert.deepEqual(multi.score(act, { picked: 'x' }), [false, false]);
  assert.deepEqual(multi.score(act, { picked: [[0, 2, 3, 3, 9, 'a', null]] }), [true, false], 'dupes and junk dropped');
  assert.deepEqual(multi.score(act, multi.initialState(act)), [false, false]);
});

test('multi: reveal(i) sets that item to its answers (sorted) and does not mutate', () => {
  const s = { picked: [[1], []] };
  const r = multi.reveal(act, s, 0);
  assert.deepEqual(r.picked, [[0, 2, 3], []]);
  assert.deepEqual(s.picked, [[1], []]);
  assert.deepEqual(multi.reveal(act, s, 7).picked, [[1], []]);
  let all = {};
  for (let i = 0; i < 2; i++) all = multi.reveal(act, all, i);
  assert.deepEqual(multi.score(act, all), [true, true]);
});

test('multi: clearWrong empties wrong items only', () => {
  const s = { picked: [[0, 2, 3], [1]] };
  const results = multi.score(act, s);
  assert.deepEqual(results, [true, false]);
  assert.deepEqual(multi.clearWrong(act, s, results).picked, [[0, 2, 3], []]);
  assert.deepEqual(multi.clearWrong(act, s, null).picked, [[], []]);
  assert.deepEqual(s.picked, [[0, 2, 3], [1]], 'clearWrong must not mutate');
});

test('multi: toggle adds / removes one option and keeps the list sorted', () => {
  let s = multi.initialState(act);
  s = multi.toggle(act, s, 0, 3);
  s = multi.toggle(act, s, 0, 0);
  assert.deepEqual(s.picked, [[0, 3], []]);
  s = multi.toggle(act, s, 0, 3);
  assert.deepEqual(s.picked, [[0], []]);
  assert.deepEqual(multi.toggle(act, s, 1, 5).picked, [[0], []], 'out-of-range option ignored');
});

test('multi: state survives a JSON round-trip', () => {
  const s = multi.reveal(act, multi.initialState(act), 1);
  const back = JSON.parse(JSON.stringify(s));
  assert.deepEqual(back, s);
  assert.deepEqual(multi.score(act, back), [false, true]);
});
