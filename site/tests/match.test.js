// Pure parts (score / reveal / clearWrong / initialState) of the "match" activity type.
// Run: node --test site/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

require('../js/activities/types/kit.js');
const match = require('../js/activities/types/match.js');

const act = {
  type: 'match',
  left: ['vital', 'gown', 'feast'],
  right: ['a long robe', 'a big meal', 'very important', 'a hat'],   // index 3 is an extra
  answers: [2, 0, 1]
};

test('match registers on EB.activityTypes with the full contract', () => {
  assert.equal(globalThis.EB.activityTypes.match, match);
  assert.equal(match.scorable, true);
  for (const fn of ['render', 'score', 'reveal', 'clearWrong', 'initialState']) {
    assert.equal(typeof match[fn], 'function', fn);
  }
});

test('match: initialState is all null, one per left item', () => {
  assert.deepEqual(match.initialState(act), { links: [null, null, null] });
  assert.deepEqual(match.initialState({ type: 'match' }), { links: [] });
});

test('match: links [2,0,null] -> [true,true,false]', () => {
  assert.deepEqual(match.score(act, { links: [2, 0, null] }), [true, true, false]);
  assert.deepEqual(match.score(act, { links: [2, 0, 1] }), [true, true, true]);
});

test('match: a link to the extra right item is wrong', () => {
  assert.deepEqual(match.score(act, { links: [2, 0, 3] }), [true, true, false]);
  assert.deepEqual(match.score(act, { links: [3, null, null] }), [false, false, false]);
});

test('match: blank or partial state scores all false, never throws', () => {
  assert.deepEqual(match.score(act, {}), [false, false, false]);
  assert.deepEqual(match.score(act, { links: [2] }), [true, false, false]);
  assert.deepEqual(match.score(act, match.initialState(act)), [false, false, false]);
});

test('match: reveal(i) links i to its answer and frees that right item from any other left', () => {
  const s = { links: [1, null, null] };            // left 0 wrongly holds right 1 (left 2's answer)
  const r = match.reveal(act, s, 2);
  assert.deepEqual(r.links, [null, null, 1]);
  assert.deepEqual(s.links, [1, null, null], 'reveal must not mutate');
  for (let i = 0; i < 3; i++) assert.equal(match.score(act, match.reveal(act, {}, i))[i], true);
  let all = {};
  for (let i = 0; i < 3; i++) all = match.reveal(act, all, i);
  assert.deepEqual(all.links, [2, 0, 1]);
});

test('match: clearWrong keeps correct links only', () => {
  const s = { links: [2, 3, 0] };
  const results = match.score(act, s);
  assert.deepEqual(results, [true, false, false]);
  const c = match.clearWrong(act, s, results);
  assert.deepEqual(c.links, [2, null, null]);
  assert.deepEqual(s.links, [2, 3, 0], 'clearWrong must not mutate');
});

test('match: state survives a JSON round-trip', () => {
  let s = match.initialState(act);
  s = match.reveal(act, s, 1);
  const back = JSON.parse(JSON.stringify(s));
  assert.deepEqual(back, s);
  assert.deepEqual(match.score(act, back), [false, true, false]);
});

test('match: link(state, l, r) moves a right item already used by another left', () => {
  assert.deepEqual(match.link(act, { links: [0, null, null] }, 1, 0).links, [null, 0, null]);
  assert.deepEqual(match.link(act, { links: [0, null, null] }, 0, 3).links, [3, null, null]);
  assert.deepEqual(match.unlink(act, { links: [0, 1, null] }, 1).links, [0, null, null]);
});
