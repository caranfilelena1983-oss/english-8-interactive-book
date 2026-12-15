// Pure parts (score / reveal / clearWrong / initialState / parse) of the "choice" activity type.
// Run: node --test site/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

require('../js/activities/types/kit.js');
const choice = require('../js/activities/types/choice.js');

const act = {
  type: 'choice',
  items: [
    { text: 'Wearing uniforms {{0}} school pride.', gaps: [{ options: ['decreases', 'enhances', 'weakens'], answer: 1 }] },
    {
      text: 'Wait {{0}} he comes, {{1}} go.',
      gaps: [{ options: ['till', 'until', 'when'], answer: 1 }, { options: ['then', 'than'], answer: 0 }]
    }
  ]
};

test('choice registers on EB.activityTypes with the full contract', () => {
  assert.equal(globalThis.EB.activityTypes.choice, choice);
  assert.equal(choice.scorable, true);
  for (const fn of ['render', 'score', 'reveal', 'clearWrong', 'initialState']) {
    assert.equal(typeof choice[fn], 'function', fn);
  }
});

test('choice: initialState is null per gap per item', () => {
  assert.deepEqual(choice.initialState(act), { picked: [[null], [null, null]] });
  assert.deepEqual(choice.initialState({ type: 'choice' }), { picked: [] });
});

test('choice: score has one entry per gap, item then gap, index-based', () => {
  assert.deepEqual(choice.score(act, { picked: [[1], [1, 0]] }), [true, true, true]);
  assert.deepEqual(choice.score(act, { picked: [[0], [0, 0]] }), [false, false, true]);
  assert.deepEqual(choice.score(act, { picked: [[1], [1, 1]] }), [true, true, false]);
});

test('choice: blank or partial state scores false, never throws', () => {
  assert.deepEqual(choice.score(act, {}), [false, false, false]);
  assert.deepEqual(choice.score(act, { picked: [[1]] }), [true, false, false]);
  assert.deepEqual(choice.score(act, choice.initialState(act)), [false, false, false]);
});

test('choice: reveal(2) fills only the third unit and does not mutate', () => {
  const s = { picked: [[null], [null, null]] };
  const r = choice.reveal(act, s, 2);
  assert.deepEqual(r.picked, [[null], [null, 0]]);
  assert.deepEqual(s.picked, [[null], [null, null]]);
  assert.deepEqual(choice.reveal(act, choice.reveal(act, s, 0), 1).picked, [[1], [1, null]]);
  assert.deepEqual(choice.reveal(act, s, 9).picked, [[null], [null, null]]);
});

test('choice: clearWrong keeps correct picks only', () => {
  const s = { picked: [[1], [0, 0]] };
  const results = choice.score(act, s);
  assert.deepEqual(results, [true, false, true]);
  assert.deepEqual(choice.clearWrong(act, s, results).picked, [[1], [null, 0]]);
  assert.deepEqual(choice.clearWrong(act, s, null).picked, [[null], [null, null]]);
});

test('choice: parse splits the sentence into text and gap pieces', () => {
  assert.deepEqual(choice.parse('A {{0}} b {{1}}'),
    [{ text: 'A ' }, { gap: 0 }, { text: ' b ' }, { gap: 1 }]);
  assert.deepEqual(choice.parse('{{0}}'), [{ gap: 0 }]);
  assert.deepEqual(choice.parse(null), []);
});

test('choice: a gap with accept scores any listed index; answer is always right; reveal uses answer', () => {
  const a = {
    type: 'choice',
    items: [{ text: 'Open {{0}} 5, {{1}}.', gaps: [
      { options: ['when', 'until', 'till', 'in case'], answer: 1, accept: [1, 2] },
      { options: ['x', 'y'], answer: 0, accept: [1] }
    ] }]
  };
  assert.deepEqual(choice.score(a, { picked: [[1, 0]] }), [true, true]);
  assert.deepEqual(choice.score(a, { picked: [[2, 1]] }), [true, true]);
  assert.deepEqual(choice.score(a, { picked: [[0, null]] }), [false, false]);
  assert.deepEqual(choice.score(a, { picked: [[3, 0]] }), [false, true]);
  assert.deepEqual(choice.reveal(a, { picked: [[null, null]] }, 0).picked, [[1, null]]);
  // a non-array accept is ignored (answer only)
  const b = { type: 'choice', items: [{ text: '{{0}}', gaps: [{ options: ['a', 'b'], answer: 0, accept: 'b' }] }] };
  assert.deepEqual(choice.score(b, { picked: [[1]] }), [false]);
  assert.deepEqual(choice.score(b, { picked: [[0]] }), [true]);
});
