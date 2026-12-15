// Pure helpers of the activity shell (no DOM needed).
// Run: node --test site/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const shell = require('../js/activities/shell.js');

// A fake scorable type: one unit per item; state = { answers: [...] } (may be missing/blank).
const fakeType = {
  scorable: true,
  render() {},
  score(activity, state) {
    const a = (state && state.answers) || [];
    return activity.items.map((it, i) => a[i] === it.answer);
  },
  reveal(activity, state, i) {
    const answers = ((state && state.answers) || []).slice();
    answers[i] = activity.items[i].answer;
    return { answers };
  },
  clearWrong(activity, state, results) {
    const answers = ((state && state.answers) || []).slice();
    results.forEach((ok, i) => { if (!ok) answers[i] = undefined; });
    return { answers, cleared: true };
  }
};
const activity = { id: 'x-ex1', type: 'fake', items: [{ answer: 'a' }, { answer: 'b' }, { answer: 'c' }] };

test('summarize counts correct units', () => {
  assert.deepEqual(shell.summarize([true, false, false]), { correct: 1, total: 3, allCorrect: false });
  assert.deepEqual(shell.summarize([true, true]), { correct: 2, total: 2, allCorrect: true });
});

test('summarize of no units is not "all correct"', () => {
  assert.deepEqual(shell.summarize([]), { correct: 0, total: 0, allCorrect: false });
});

test('feedbackFor returns the exact strings', () => {
  assert.deepEqual(shell.feedbackFor({ correct: 3, total: 3, allCorrect: true }), { emoji: '🎉', message: 'Well done!' });
  assert.deepEqual(shell.feedbackFor({ correct: 1, total: 3, allCorrect: false }), { emoji: '🤔', message: 'Oops! Try again.' });
  assert.deepEqual(shell.feedbackFor({ correct: 0, total: 0, allCorrect: false }), { emoji: '🤔', message: 'Oops! Try again.' });
});

test('runCheck with one blank and one correct unit returns [false, true]', () => {
  const two = { id: 'x', items: [{ answer: 'a' }, { answer: 'b' }] };
  assert.deepEqual(shell.runCheck(fakeType, two, { answers: [undefined, 'b'] }), [false, true]);
});

test('runCheck never throws on blank state or a crashing type', () => {
  assert.deepEqual(shell.runCheck(fakeType, activity, undefined), [false, false, false]);
  assert.deepEqual(shell.runCheck(fakeType, activity, null), [false, false, false]);
  const crashing = Object.assign({}, fakeType, { score() { throw new Error('boom'); } });
  assert.deepEqual(shell.runCheck(crashing, activity, {}), []);
  const weird = Object.assign({}, fakeType, { score() { return [1, 0, 'yes']; } });
  assert.deepEqual(shell.runCheck(weird, activity, {}), [true, false, true]);
});

test('runTryAgain returns the state from type.clearWrong, keeping correct units', () => {
  const state = { answers: ['a', 'x', 'c'] };
  const results = shell.runCheck(fakeType, activity, state);
  assert.deepEqual(results, [true, false, true]);
  const next = shell.runTryAgain(fakeType, activity, state, results);
  assert.deepEqual(next, { answers: ['a', undefined, 'c'], cleared: true });
});

test('runTryAgain keeps the state when the type fails', () => {
  const state = { answers: ['a'] };
  const bad = Object.assign({}, fakeType, { clearWrong() { throw new Error('boom'); } });
  assert.equal(shell.runTryAgain(bad, activity, state, [true]), state);
});

test('runShowNext reveals the first unit that is not correct', () => {
  const next = shell.runShowNext(fakeType, activity, { answers: ['a', 'x', undefined] });
  assert.deepEqual(next, { answers: ['a', 'b', undefined] });
  const done = { answers: ['a', 'b', 'c'] };
  assert.equal(shell.runShowNext(fakeType, activity, done), done);
});

test('runShowAll reveals every unit', () => {
  const next = shell.runShowAll(fakeType, activity, {});
  assert.deepEqual(next, { answers: ['a', 'b', 'c'] });
  assert.deepEqual(shell.runCheck(fakeType, activity, next), [true, true, true]);
});

test('orderActivities sorts by unit, lesson, then array order', () => {
  const lessons = {
    u2l1: { id: 'u2l1', unit: 2, lesson: 1, activities: [{ id: 'u2l1-ex1' }] },
    u1l2: { id: 'u1l2', unit: 1, lesson: 2, activities: [{ id: 'u1l2-ex3' }, { id: 'u1l2-ex1' }] },
    u1l1: { id: 'u1l1', unit: 1, lesson: 1, activities: [{ id: 'u1l1-ex5' }] },
    u1l10: { id: 'u1l10', unit: 1, lesson: 10 },
    u1l3: { id: 'u1l3', unit: 1, lesson: 3, activities: [{ id: 'u1l3-ex2' }] }
  };
  const order = shell.orderActivities(lessons);
  assert.deepEqual(order.map((e) => e.id), ['u1l1-ex5', 'u1l2-ex3', 'u1l2-ex1', 'u1l3-ex2', 'u2l1-ex1']);
  assert.equal(order[1].lessonId, 'u1l2');
  assert.equal(order[1].activity, lessons.u1l2.activities[0]);
  assert.deepEqual(shell.orderActivities(undefined), []);
});

test('orderActivities leaves out key-only activities (interactive: false)', () => {
  const lessons = {
    u1l1: { id: 'u1l1', unit: 1, lesson: 1, activities: [
      { id: 'ex4', interactive: false }, { id: 'ex5' }, { id: 'ex6', interactive: true },
      { id: 'ex7b', interactive: false }, { id: 'ex8' }
    ] }
  };
  const order = shell.orderActivities(lessons);
  assert.deepEqual(order.map((e) => e.id), ['ex5', 'ex6', 'ex8']);
  assert.deepEqual(shell.neighbors(order, 'ex6'), { prev: 'ex5', next: 'ex8' });
});

test('hasInput: true only when the state holds something the learner typed or chose', () => {
  assert.equal(shell.hasInput(undefined), false);
  assert.equal(shell.hasInput({}), false);
  assert.equal(shell.hasInput({ values: ['', '  '] }), false, 'blank typein');
  assert.equal(shell.hasInput({ picked: [null, null] }), false, 'blank single');
  assert.equal(shell.hasInput({ picks: [] }), false, 'blank correct');
  assert.equal(shell.hasInput({ notes: ['', ''], shown: [false, false] }), false, 'blank open');
  assert.equal(shell.hasInput({ values: ['', 'vital'] }), true);
  assert.equal(shell.hasInput({ picked: [null, 0] }), true, 'option index 0 counts');
  assert.equal(shell.hasInput({ placed: [null, 3] }), true);
  assert.equal(shell.hasInput({ picks: [{ item: 0, start: 1, end: 1, value: 'x' }] }), true);
  assert.equal(shell.hasInput({ notes: ['', ''], shown: [true, false] }), true, 'a shown sample counts');
});

test('neighbors gives prev/next ids, null at the ends', () => {
  const order = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(shell.neighbors(order, 'a'), { prev: null, next: 'b' });
  assert.deepEqual(shell.neighbors(order, 'b'), { prev: 'a', next: 'c' });
  assert.deepEqual(shell.neighbors(order, 'c'), { prev: 'b', next: null });
  assert.deepEqual(shell.neighbors(order, 'zz'), { prev: null, next: null });
});

test('splitParagraphs splits text bodies on blank lines', () => {
  assert.deepEqual(shell.splitParagraphs('One\nstill one.\n\n  Two.\n \n\nThree'), ['One\nstill one.', 'Two.', 'Three']);
  assert.deepEqual(shell.splitParagraphs(''), []);
});

test('whereLabel: "Unit U · Lesson N", or the lesson label when it has one; page appended', () => {
  assert.equal(shell.whereLabel({ unit: 1, lesson: 3 }, 12), 'Unit 1 · Lesson 3 · p. 12');
  assert.equal(shell.whereLabel({ unit: 1, lesson: 7, label: 'Progress Test' }, 24), 'Unit 1 · Progress Test · p. 24');
  assert.equal(shell.whereLabel({ unit: 1, lesson: 2 }), 'Unit 1 · Lesson 2');
  assert.equal(shell.whereLabel({}, 5), 'p. 5');
  assert.equal(shell.whereLabel(null, null), '');
});

test('exText: exLabel (e.g. "7b") wins over the numeric ex; nothing gives an empty string', () => {
  assert.equal(shell.exText({ ex: 7 }), '7');
  assert.equal(shell.exText({ ex: 7, exLabel: '7b' }), '7b');
  assert.equal(shell.exText({ ex: 7, exLabel: '' }), '7');
  assert.equal(shell.exText({ ex: 0 }), '0');
  assert.equal(shell.exText({}), '');
  assert.equal(shell.exText(null), '');
});

test('packState / unpackState: saved answers carry the activity rev; a mismatch is discarded', () => {
  const act = { id: 'x', rev: 'abc123' };
  const packed = shell.packState(act, { values: ['a'] });
  assert.deepEqual(JSON.parse(JSON.stringify(packed)), { rev: 'abc123', state: { values: ['a'] } });
  assert.deepEqual(shell.unpackState(act, JSON.parse(JSON.stringify(packed))), { values: ['a'] });
  // content changed since the answers were saved
  assert.equal(shell.unpackState({ id: 'x', rev: 'zzz' }, packed), null);
  // legacy raw state (saved before revs existed), null, junk
  assert.equal(shell.unpackState(act, { values: ['a'] }), null);
  assert.equal(shell.unpackState(act, null), null);
  assert.equal(shell.unpackState(act, 'null'), null);
  assert.equal(shell.unpackState(act, [1, 2]), null);
  assert.equal(shell.unpackState(act, { rev: 'abc123' }), null, 'no state field');
  // an activity without a rev (tests, unbuilt data) still round-trips, but never takes legacy state
  const bare = { id: 'y' };
  assert.deepEqual(shell.unpackState(bare, JSON.parse(JSON.stringify(shell.packState(bare, { v: 1 })))), { v: 1 });
  assert.equal(shell.unpackState(bare, { v: 1 }), null);
});
