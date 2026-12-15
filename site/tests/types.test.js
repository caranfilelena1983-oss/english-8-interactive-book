// Pure parts (score / reveal / clearWrong / initialState) of the pilot activity types.
// Run: node --test site/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

require('../js/core/answers.js');
require('../js/activities/types/kit.js');
const single = require('../js/activities/types/single.js');
const typein = require('../js/activities/types/typein.js');
const dragfill = require('../js/activities/types/dragfill.js');
const correct = require('../js/activities/types/correct.js');
const open = require('../js/activities/types/open.js');

test('all five types register on EB.activityTypes', () => {
  const reg = globalThis.EB.activityTypes;
  assert.equal(reg.single, single);
  assert.equal(reg.typein, typein);
  assert.equal(reg.dragfill, dragfill);
  assert.equal(reg.correct, correct);
  assert.equal(reg.open, open);
  for (const t of [single, typein, dragfill, correct, open]) {
    for (const fn of ['render', 'score', 'reveal', 'clearWrong', 'initialState']) {
      assert.equal(typeof t[fn], 'function', fn);
    }
  }
});

/* ---------------- single ---------------- */
const singleAct = {
  type: 'single',
  items: [
    { q: 'Q1', options: ['a', 'b', 'c'], answer: 1 },
    { q: 'Q2', options: ['a', 'b'], answer: 1 }
  ]
};

test('single: scorable, picked [1, null] -> [true, false]', () => {
  assert.equal(single.scorable, true);
  assert.deepEqual(single.score(singleAct, { picked: [1, null] }), [true, false]);
  assert.deepEqual(single.score(singleAct, { picked: [0, 1] }), [false, true]);
});

test('single: blank state scores all false', () => {
  assert.deepEqual(single.score(singleAct, {}), [false, false]);
  assert.deepEqual(single.score(singleAct, single.initialState(singleAct)), [false, false]);
});

test('single: reveal and clearWrong', () => {
  const s = { picked: [0, null] };
  const r = single.reveal(singleAct, s, 0);
  assert.equal(single.score(singleAct, r)[0], true);
  assert.deepEqual(s, { picked: [0, null] }, 'reveal must not mutate');
  const c = single.clearWrong(singleAct, { picked: [0, 1] }, [false, true]);
  assert.deepEqual(c.picked, [null, 1]);
});

/* ---------------- typein ---------------- */
const typeinAct = {
  type: 'typein',
  items: [
    { prompt: 'They are happy, {{}}?', accept: ["aren't they"] },
    { prompt: 'She can swim, {{}}?', accept: ["can't she", 'cannot she'] }
  ]
};

test("typein: accept [\"aren't they\"], value \"Aren’t they?\" -> true", () => {
  assert.equal(typein.scorable, true);
  const one = { items: [typeinAct.items[0]] };
  assert.deepEqual(typein.score(one, { values: ['Aren’t they?'] }), [true]);
  assert.deepEqual(typein.score(typeinAct, { values: ['Aren’t they?', 'can she'] }), [true, false]);
  assert.deepEqual(typein.score(typeinAct, {}), [false, false]);
});

test('typein: reveal and clearWrong', () => {
  for (let i = 0; i < 2; i++) {
    assert.equal(typein.score(typeinAct, typein.reveal(typeinAct, {}, i))[i], true);
  }
  const c = typein.clearWrong(typeinAct, { values: ["aren't they", 'nope'] }, [true, false]);
  assert.deepEqual(c.values, ["aren't they", '']);
});

/* ---- typein: several gaps in one item ("accepts": one accept list per gap) ---- */
const tiMulti = {
  type: 'typein',
  items: [
    { prompt: 'The river {{}} (freeze) if it {{}} (be) very cold.', accepts: [['freezes'], ['is']] },
    { prompt: 'Plants {{}} (die) without water.', accept: ['die'] },
    { prompt: 'If you {{}} (heat) ice, it {{}} (melt) and {{}} (turn) into water.', accepts: [['heat'], ['melts'], ['turns']] }
  ]
};

test('typein multi-gap: one unit per gap, in order (item, then gap)', () => {
  assert.equal(typein.score(tiMulti, {}).length, 6);
  assert.deepEqual(typein.score(tiMulti, { values: ['freezes', 'is', 'die', 'heat', 'melts', 'turns'] }),
    [true, true, true, true, true, true]);
  assert.deepEqual(typein.initialState(tiMulti).values, ['', '', '', '', '', '']);
});

test('typein multi-gap: a wrong word in one gap is never correct, and never borrows another gap', () => {
  // the two answers swapped, a right word in the wrong gap, both answers typed in one gap
  assert.deepEqual(typein.score(tiMulti, { values: ['is', 'freezes', 'die', 'melts', 'heat', 'turns'] }),
    [false, false, true, false, false, true]);
  assert.deepEqual(typein.score(tiMulti, { values: ['freezes, is', '', 'dies', 'heat', 'melt', 'turns'] }),
    [false, false, false, true, false, true]);
  assert.deepEqual(typein.score(tiMulti, { values: ['freezes', 'freezes', 'die', 'heats', 'melts', 'turn'] }),
    [true, false, true, false, true, false]);
});

test('typein multi-gap: reveal fills one gap with its accepts[g][0]; clearWrong clears only wrong gaps', () => {
  for (let i = 0; i < 6; i++) {
    const s = typein.reveal(tiMulti, {}, i);
    const r = typein.score(tiMulti, s);
    assert.equal(r[i], true, 'unit ' + i);
    assert.equal(r.filter(Boolean).length, 1, 'only unit ' + i);
  }
  const c = typein.clearWrong(tiMulti, { values: ['freezes', 'was', 'die', 'heat', 'melt', 'turns'] },
    [true, false, true, true, false, true]);
  assert.deepEqual(c.values, ['freezes', '', 'die', 'heat', '', 'turns']);
});

test('typein multi-gap: the single-gap accept still works next to accepts', () => {
  assert.deepEqual(typein.score({ items: [tiMulti.items[1]] }, { values: ['Die.'] }), [true]);
  assert.deepEqual(typein.score({ items: [tiMulti.items[1]] }, { values: ['dies'] }), [false]);
});

/* ---------------- dragfill ---------------- */
test('dragfill: acceptSets accept a whole alternative assignment, not a half of it', () => {
  // bank: 0 silly, 1 boring, 2 green; key silly / green / boring, alternative boring / green / silly
  const act = { id: 'as', type: 'dragfill', bank: ['silly', 'boring', 'green'], text: '{{0}} {{1}} {{2}}',
    answers: ['silly', 'green', 'boring'], acceptSets: [['boring', 'green', 'silly']] };
  assert.deepEqual(dragfill.score(act, { placed: [0, 2, 1] }), [true, true, true]);
  assert.deepEqual(dragfill.score(act, { placed: [1, 2, 0] }), [true, true, true]);
  assert.deepEqual(dragfill.score(act, { placed: [1, 2, null] }), [false, true, false]);
  assert.deepEqual(dragfill.score(act, { placed: [2, 0, 1] }), [false, false, true]);
});

const dfAct = {
  type: 'dragfill',
  bank: ['mark', 'fill up'],
  text: 'They {{0}} the hall and {{1}} the day.',
  answers: ['fill up', 'mark']
};

test('dragfill: placed [1,0] -> [true,true]; [0,null] -> [false,false]', () => {
  assert.equal(dragfill.scorable, true);
  assert.deepEqual(dragfill.score(dfAct, { placed: [1, 0] }), [true, true]);
  assert.deepEqual(dragfill.score(dfAct, { placed: [0, null] }), [false, false]);
  assert.deepEqual(dragfill.score(dfAct, {}), [false, false]);
});

test('dragfill: clearWrong empties only wrong gaps and returns their words to the bank', () => {
  const act = { bank: ['mark', 'fill up', 'gown'], text: '{{0}} {{1}} {{2}}', answers: ['fill up', 'mark', 'gown'] };
  const state = { placed: [1, 2, 0] };            // gap0 right, gap1 "gown" wrong, gap2 "mark" wrong
  const results = dragfill.score(act, state);
  assert.deepEqual(results, [true, false, false]);
  const next = dragfill.clearWrong(act, state, results);
  assert.deepEqual(next.placed, [1, null, null]);
  assert.deepEqual(dragfill.usedChips(act, next), [false, true, false], 'words of wrong gaps are back in the bank');
  assert.deepEqual(state.placed, [1, 2, 0], 'clearWrong must not mutate');
});

test('dragfill: reveal(i) makes gap i correct, taking its word from a wrong gap if needed', () => {
  // "fill up" (bank 1) sits wrongly in gap 1; revealing gap 0 must move it.
  const r = dragfill.reveal(dfAct, { placed: [null, 1] }, 0);
  assert.deepEqual(r.placed, [1, null]);
  assert.equal(dragfill.score(dfAct, r)[0], true);
  for (let i = 0; i < 2; i++) assert.equal(dragfill.score(dfAct, dragfill.reveal(dfAct, {}, i))[i], true);
});

test('dragfill: duplicate bank words are distinct chips but score the same', () => {
  const act = { bank: ['the', 'the', 'a'], text: '{{0}} {{1}}', answers: ['the', 'the'] };
  assert.deepEqual(dragfill.score(act, { placed: [1, 0] }), [true, true]);
  let s = {};
  s = dragfill.reveal(act, s, 0);
  s = dragfill.reveal(act, s, 1);
  assert.deepEqual(dragfill.score(act, s), [true, true]);
  assert.notEqual(s.placed[0], s.placed[1], 'each chip is used once');
});

/* ---------------- correct ---------------- */
const crAct = {
  type: 'correct',
  items: [
    {
      text: 'A Family Feast school tradition is celebrated on Halloween.',
      errors: [{ wrong: 'Halloween', accept: ['Thanksgiving', 'Thanksgiving Day'] }]
    }
  ]
};
// tokens: 0 A, 1 Family, 2 Feast, 3 school, 4 tradition, 5 is, 6 celebrated, 7 on, 8 Halloween

test('correct: tokenize splits words and keeps separators out', () => {
  const t = correct.tokenize('Don’t stop, well-known students!');
  assert.deepEqual(t.map((x) => x.w), ['Don’t', 'stop', 'well-known', 'students']);
  assert.deepEqual(correct.tokenize(crAct.items[0].text).length, 9);
});

test('correct: error nth picks a later occurrence of the wrong word', () => {
  const act = { id: 'nth', type: 'correct', items: [{ text: 'Denis is not coming – he will is helping.', errors: [{ wrong: 'is', nth: 2, accept: ['be'] }] }] };
  const toks = correct.tokenize(act.items[0].text).map((x) => x.w);
  const second = toks.lastIndexOf('is');
  assert.deepEqual(correct.score(act, { picks: [{ item: 0, start: second, end: second, value: 'be' }] }), [true]);
  assert.deepEqual(correct.score(act, { picks: [{ item: 0, start: 1, end: 1, value: 'be' }] }), [false]);
  assert.deepEqual(correct.score(act, { picks: [{ item: 0, start: second - 1, end: second, value: 'will be' }] }), [true]);
  const shown = correct.reveal(act, { picks: [] }, 0);
  assert.equal(shown.picks[0].start, second);
});

test('correct: a plural possessive keeps its apostrophe (s’ / s\')', () => {
  assert.deepEqual(correct.tokenize('No, this is Bills’ book.').map((x) => x.w), ['No', 'this', 'is', 'Bills’', 'book']);
  assert.deepEqual(correct.tokenize("my parents' house").map((x) => x.w), ['my', "parents'", 'house']);
  assert.deepEqual(correct.tokenize('the kid’s toys, it’s').map((x) => x.w), ['the', 'kid’s', 'toys', 'it’s']);
  assert.deepEqual(correct.tokenize('‘Hello’ and ‘Yes’').map((x) => x.w), ['Hello', 'and', 'Yes']);
  const act = { id: 'pp', type: 'correct', items: [{ text: 'No, this is Bills’ book.', errors: [{ wrong: 'Bills’', accept: ['Bill’s'] }] }] };
  assert.deepEqual(correct.score(act, { picks: [{ item: 0, start: 3, end: 3, value: "Bill's" }] }), [true]);
});

test('correct: exact pick with accepted value -> [true]', () => {
  assert.equal(correct.scorable, true);
  const s = { picks: [{ item: 0, start: 8, end: 8, value: 'thanksgiving' }] };
  assert.deepEqual(correct.score(crAct, s), [true]);
});

test('correct: pick on "school" -> [false]; no pick -> [false]', () => {
  assert.deepEqual(correct.score(crAct, { picks: [{ item: 0, start: 3, end: 3, value: 'Thanksgiving' }] }), [false]);
  assert.deepEqual(correct.score(crAct, { picks: [] }), [false]);
  assert.deepEqual(correct.score(crAct, {}), [false]);
});

test('correct: pick must cover exactly the wrong words and the value must be accepted', () => {
  const too = { picks: [{ item: 0, start: 7, end: 8, value: 'Thanksgiving' }] };
  assert.deepEqual(correct.score(crAct, too), [false]);
  const badValue = { picks: [{ item: 0, start: 8, end: 8, value: 'Easter' }] };
  assert.deepEqual(correct.score(crAct, badValue), [false]);
});

const cr2 = {
  items: [
    { text: 'Students wear meaningless gowns at the start of school.',
      errors: [{ wrong: 'meaningless', accept: ['meaningful'] }, { wrong: 'start of', accept: ['end of'] }] },
    { text: 'The day is celebrated in Moldova.', errors: [{ wrong: 'Moldova', accept: ['India'] }] }
  ]
};
// item0 tokens: 0 Students 1 wear 2 meaningless 3 gowns 4 at 5 the 6 start 7 of 8 school

test('correct: units are errors across items in order (two errors -> two results)', () => {
  const s = { picks: [
    { item: 1, start: 5, end: 5, value: 'India' },
    { item: 0, start: 6, end: 7, value: 'end of' }
  ] };
  assert.deepEqual(correct.score(cr2, s), [false, true, true]);
  assert.equal(correct.score(cr2, {}).length, 3);
});

test('correct: reveal(i) adds/replaces the pick for that error', () => {
  for (let i = 0; i < 3; i++) {
    assert.equal(correct.score(cr2, correct.reveal(cr2, {}, i))[i], true, 'unit ' + i);
  }
  // a wrong overlapping pick is replaced, other picks kept
  const s = { picks: [{ item: 0, start: 6, end: 6, value: 'end' }, { item: 1, start: 5, end: 5, value: 'India' }] };
  const r = correct.reveal(cr2, s, 1);
  assert.deepEqual(r.picks.filter((p) => p.item === 0), [{ item: 0, start: 6, end: 7, value: 'end of' }]);
  assert.equal(r.picks.length, 2);
  assert.deepEqual(correct.score(cr2, r), [false, true, true]);
  assert.equal(s.picks[0].end, 6, 'reveal must not mutate');
});

test('correct: clearWrong keeps only picks that make an error correct', () => {
  const s = { picks: [
    { item: 0, start: 2, end: 2, value: 'meaningful' },   // right
    { item: 0, start: 6, end: 7, value: 'middle of' },    // right words, wrong value
    { item: 0, start: 3, end: 3, value: 'robes' },        // not an error at all
    { item: 1, start: 5, end: 5, value: 'India' }         // right
  ] };
  const results = correct.score(cr2, s);
  assert.deepEqual(results, [true, false, true]);
  const c = correct.clearWrong(cr2, s, results);
  assert.deepEqual(c.picks, [s.picks[0], s.picks[3]]);
});

test('correct: repeated wrong text — the k-th error maps to the k-th occurrence; position matters', () => {
  const twoGo = { id: 't-go', items: [{ text: 'He go to school and he go home.',
    errors: [{ wrong: 'go', accept: ['goes'] }, { wrong: 'go', accept: ['goes'] }] }] };
  // tokens: 0 He 1 go 2 to 3 school 4 and 5 he 6 go 7 home
  assert.deepEqual(correct.score(twoGo, { picks: [{ item: 0, start: 1, end: 1, value: 'goes' }] }), [true, false]);
  assert.deepEqual(correct.score(twoGo, { picks: [{ item: 0, start: 6, end: 6, value: 'goes' }] }), [false, true]);
  const both = { picks: [{ item: 0, start: 1, end: 1, value: 'goes' }, { item: 0, start: 6, end: 6, value: 'goes' }] };
  assert.deepEqual(correct.score(twoGo, both), [true, true]);

  const oneIn = { id: 't-in', items: [{ text: 'He go in the park in the morning.', errors: [{ wrong: 'in', accept: ['at'] }] }] };
  // tokens: 0 He 1 go 2 in 3 the 4 park 5 in 6 the 7 morning
  assert.deepEqual(correct.score(oneIn, { picks: [{ item: 0, start: 2, end: 2, value: 'at' }] }), [true]);
  assert.deepEqual(correct.score(oneIn, { picks: [{ item: 0, start: 5, end: 5, value: 'at' }] }), [false]);
});

test('correct: reveal finds the wrong text on token boundaries (not inside another word)', () => {
  const act = { id: 't-sing', items: [{ text: 'Children sing a song in the hall.', errors: [{ wrong: 'in', accept: ['at'] }] }] };
  const r = correct.reveal(act, {}, 0);
  assert.deepEqual(r.picks, [{ item: 0, start: 4, end: 4, value: 'at' }]);
  assert.deepEqual(correct.score(act, r), [true]);
});

test('correct: reveal for an error that is not the first occurrence', () => {
  const twoGo = { id: 't-go2', items: [{ text: 'He go to school and he go home.',
    errors: [{ wrong: 'go', accept: ['goes'] }, { wrong: 'go', accept: ['goes'] }] }] };
  const r = correct.reveal(twoGo, {}, 1);
  assert.deepEqual(r.picks, [{ item: 0, start: 6, end: 6, value: 'goes' }]);
  assert.deepEqual(correct.score(twoGo, r), [false, true]);
  const all = correct.reveal(twoGo, r, 0);
  assert.deepEqual(correct.score(twoGo, all), [true, true]);
  // clearWrong uses the same spans: a "goes" pick on the 2nd go survives only if unit 1 is correct
  assert.deepEqual(correct.clearWrong(twoGo, r, correct.score(twoGo, r)).picks, r.picks);
});

test('correct: an error whose wrong text is not in the sentence never scores and does not throw', () => {
  const act = { id: 't-missing', items: [{ text: 'They celebrate at home.', errors: [{ wrong: 'school', accept: ['home'] }] }] };
  const warn = console.warn;
  const calls = [];
  console.warn = (...a) => calls.push(a.join(' '));
  try {
    assert.deepEqual(correct.score(act, { picks: [{ item: 0, start: 3, end: 3, value: 'home' }] }), [false]);
    assert.deepEqual(correct.score(act, {}), [false]);
    assert.deepEqual(correct.reveal(act, {}, 0), { picks: [] });
  } finally {
    console.warn = warn;
  }
  assert.equal(calls.length, 1, 'warns once');
  assert.match(calls[0], /t-missing/);
});

/* ---- correct: a pick that is a little larger than the mistake (C7) ---- */
const wheel = { id: 't-wheel', items: [{
  text: 'On disAbility Awareness Day a professional wheelchair football team watches a game.',
  errors: [{ wrong: 'football', accept: ['basketball'] }, { wrong: 'watches', accept: ['plays', 'is playing'] }]
}] };
// tokens: 0 On 1 disAbility 2 Awareness 3 Day 4 a 5 professional 6 wheelchair 7 football 8 team 9 watches 10 a 11 game

test('correct: a pick covering the mistake plus unchanged neighbours is accepted ("football team" -> "basketball team")', () => {
  assert.deepEqual(correct.score(wheel, { picks: [{ item: 0, start: 7, end: 8, value: 'basketball team' }] }), [true, false]);
  assert.deepEqual(correct.score(wheel, { picks: [{ item: 0, start: 6, end: 8, value: 'Wheelchair Basketball team.' }] }), [true, false],
    'case and end punctuation are normalised like any answer');
  assert.deepEqual(correct.score(crAct, { picks: [{ item: 0, start: 7, end: 8, value: 'on Thanksgiving' }] }), [true], '"on Halloween" -> "on Thanksgiving"');
  assert.deepEqual(correct.score(crAct, { picks: [{ item: 0, start: 7, end: 8, value: 'on Thanksgiving Day' }] }), [true]);
});

test('correct: a larger pick is rejected when it changes a word outside the mistake or covers another mistake', () => {
  assert.deepEqual(correct.score(wheel, { picks: [{ item: 0, start: 7, end: 8, value: 'basketball club' }] }), [false, false], 'changed "team"');
  assert.deepEqual(correct.score(wheel, { picks: [{ item: 0, start: 7, end: 8, value: 'basketball' }] }), [false, false], 'dropped "team"');
  assert.deepEqual(correct.score(wheel, { picks: [{ item: 0, start: 7, end: 9, value: 'basketball team plays' }] }), [false, false],
    'one pick may not fix two mistakes');
  assert.deepEqual(correct.score(crAct, { picks: [{ item: 0, start: 7, end: 8, value: 'Thanksgiving' }] }), [false], '"on" dropped');
  // clearWrong keeps an accepted larger pick
  const s = { picks: [{ item: 0, start: 7, end: 8, value: 'basketball team' }] };
  assert.deepEqual(correct.clearWrong(wheel, s, correct.score(wheel, s)).picks, s.picks);
});

test('correct: leaveAction — an outside tap commits typed text, an empty popover just closes', () => {
  assert.equal(correct.leaveAction(null, 'x'), null, 'nothing open');
  assert.equal(correct.leaveAction({ item: 0, start: 1, end: 1, edit: -1 }, 'basketball'), 'commit');
  assert.equal(correct.leaveAction({ item: 0, start: 1, end: 1, edit: -1 }, '   '), 'close');
  assert.equal(correct.leaveAction({ item: 0, start: 1, end: 1, edit: 2 }, 'plays'), 'commit');
  assert.equal(correct.leaveAction({ item: 0, start: 1, end: 1, edit: 2 }, ''), 'close', 'editing: an empty box never deletes on an outside tap');
});

/* ---------------- item labels (D3) ---------------- */
const kit = globalThis.EB.typeKit;

test('typeKit.label: numbers by default, a–z when the activity says numbering "letters"', () => {
  assert.equal(kit.label({}, 0), '1');
  assert.equal(kit.label({ numbering: 'numbers' }, 5), '6');
  assert.equal(kit.label({ numbering: 'letters' }, 0), 'a');
  assert.equal(kit.label({ numbering: 'letters' }, 5), 'f');
  assert.equal(kit.label(null, 2), '3');
});

/* ---------------- open ---------------- */
const openAct = { items: [{ prompt: 'Why?', sample: 'Because.' }, { prompt: 'How?', sample: 'Like this.' }] };

test('open: not scorable; one unit per item; reveal shows the sample, keeps notes', () => {
  assert.equal(open.scorable, false);
  assert.equal(open.score(openAct, {}).length, 2);
  const r = open.reveal(openAct, { notes: ['my idea'] }, 1);
  assert.deepEqual(r.notes, ['my idea', '']);
  assert.deepEqual(r.shown, [false, true]);
  assert.deepEqual(open.clearWrong(openAct, r, [false, false]), r);
});

test('state survives a JSON round trip for every type', () => {
  const pairs = [
    [single, singleAct, single.reveal(singleAct, {}, 0)],
    [typein, typeinAct, typein.reveal(typeinAct, {}, 1)],
    [dragfill, dfAct, dragfill.reveal(dfAct, {}, 0)],
    [correct, cr2, correct.reveal(cr2, {}, 2)],
    [open, openAct, open.reveal(openAct, {}, 0)]
  ];
  for (const [t, act, s] of pairs) {
    assert.deepEqual(t.score(act, JSON.parse(JSON.stringify(s))), t.score(act, s));
    assert.deepEqual(JSON.parse(JSON.stringify(t.initialState(act))), t.initialState(act));
  }
});

/* ---- correct: alts (a correction that deletes a word or merges two into one) ---- */
const altAct = { id: 'alts', type: 'correct', items: [
  { text: 'Denis is not coming – he will is helping.',
    errors: [{ wrong: 'is', nth: 2, accept: ['be'], alts: [{ span: 'will is', accept: ['is'] }] }] },
  { text: 'They are going on a three day’s holiday.',
    errors: [{ wrong: 'day’s', accept: ['days’'], alts: [{ span: 'three day’s', accept: ['three-day'] }, { span: 'a three day’s', accept: ['three days’'] }] }] },
  { text: 'Who will be help with the cooking and the cleaning?',
    errors: [{ wrong: 'help', accept: ['helping'], alts: [{ span: 'be help', accept: ['help'] }, { span: 'will be help', accept: ['is helping'] }] },
      { wrong: 'cleaning', accept: ['washing'] }] }
] };
const tokIdx = (i, w, n) => { const t = correct.tokenize(altAct.items[i].text).map((x) => x.w); let k = -1; for (let c = 0; c < (n || 1); c++) k = t.indexOf(w, k + 1); return k; };

test('correct alts: a pick covering an alt span with an accepted value fixes the error', () => {
  const will = tokIdx(0, 'will');
  assert.deepEqual(correct.score(altAct, { picks: [{ item: 0, start: will, end: will + 1, value: 'is' }] }).slice(0, 1), [true]);
  const three = tokIdx(1, 'three');
  assert.equal(correct.score(altAct, { picks: [{ item: 1, start: three, end: three + 1, value: 'three-day' }] })[1], true);
  assert.equal(correct.score(altAct, { picks: [{ item: 1, start: three - 1, end: three + 1, value: 'three days’' }] })[1], true);
  const be = tokIdx(2, 'be');
  assert.equal(correct.score(altAct, { picks: [{ item: 2, start: be, end: be + 1, value: 'help' }] })[2], true);
  assert.equal(correct.score(altAct, { picks: [{ item: 2, start: be - 1, end: be + 1, value: 'is helping' }] })[2], true);
  // the keyed correction and the old "larger pick" rule still work
  const h = tokIdx(2, 'help');
  assert.equal(correct.score(altAct, { picks: [{ item: 2, start: h, end: h, value: 'helping' }] })[2], true);
  assert.equal(correct.score(altAct, { picks: [{ item: 2, start: be, end: be + 1, value: 'be helping' }] })[2], true);
});

test('correct alts: never score a wrong correction', () => {
  const will = tokIdx(0, 'will'), three = tokIdx(1, 'three'), be = tokIdx(2, 'be'), h = tokIdx(2, 'help');
  const s = (i, a, b, v) => correct.score(altAct, { picks: [{ item: i, start: a, end: b, value: v }] });
  assert.equal(s(0, will, will + 1, 'will')[0], false, 'deleting the wrong word');
  assert.equal(s(0, will, will + 1, 'be')[0], false, 'alt span needs the alt accept list');
  assert.equal(s(0, will, will + 1, '')[0], false, 'empty value');
  assert.equal(s(0, will, will, 'is')[0], false, 'pick on "will" alone');
  assert.equal(s(1, three, three + 1, 'three days')[1], false);
  assert.equal(s(1, three - 1, three + 1, 'three-day')[1], false, 'accept list belongs to its own span');
  assert.equal(s(1, three, three, 'three-day')[1], false, 'pick must cover the alt span exactly');
  assert.equal(s(2, h, h, 'help')[2], false, 'unchanged word');
  assert.equal(s(2, be - 1, be + 1, 'help')[2], false, '"will be help" -> "help" is not accepted');
  assert.equal(s(2, be, be + 1, 'is helping')[2], false);
  assert.equal(s(2, be, h, 'be')[2], false);
  // an alt pick on another item does not count
  assert.equal(correct.score(altAct, { picks: [{ item: 1, start: will, end: will + 1, value: 'is' }] })[0], false);
});

test('correct alts: an alt occurrence that does not contain the error span is ignored', () => {
  const act = { id: 'alt2', type: 'correct', items: [{ text: 'big is big is fine',
    errors: [{ wrong: 'is', nth: 2, accept: ['are'], alts: [{ span: 'big is', accept: ['ok'] }] }] }] };
  // occurrences of "big is": tokens 0-1 and 2-3; the error is token 3
  assert.deepEqual(correct.score(act, { picks: [{ item: 0, start: 0, end: 1, value: 'ok' }] }), [false]);
  assert.deepEqual(correct.score(act, { picks: [{ item: 0, start: 2, end: 3, value: 'ok' }] }), [true]);
});

test('correct alts: an alt span that also covers another error never scores', () => {
  const act = { id: 'alt3', type: 'correct', items: [{ text: 'he go school yesterday',
    errors: [{ wrong: 'go', accept: ['went'], alts: [{ span: 'go school', accept: ['went to school'] }] },
      { wrong: 'school', accept: ['to school'] }] }] };
  assert.deepEqual(correct.score(act, { picks: [{ item: 0, start: 1, end: 2, value: 'went to school' }] }), [false, false]);
});

test('correct alts: clearWrong keeps an alt correction; reveal still uses accept[0]', () => {
  const will = tokIdx(0, 'will');
  const st = { picks: [{ item: 0, start: will, end: will + 1, value: 'is' }] };
  const res = correct.score(altAct, st);
  assert.deepEqual(correct.clearWrong(altAct, st, res).picks.length, 1);
  const r = correct.reveal(altAct, { picks: [] }, 1).picks[0];
  assert.equal(r.value, 'days’');
});

test('correct alts (u3l3-ex10 item 6 data): "will be help" -> "will help" / "is helping" fix it; "will helps" does not', () => {
  const fs = require('fs'), path = require('path');
  const lesson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'content', 'lessons', 'u3l3.json'), 'utf8'));
  const act = lesson.activities.find((a) => a.id === 'u3l3-ex10');
  const i = act.items.findIndex((it) => /Who will be help/.test(it.text));
  const toks = correct.tokenize(act.items[i].text).map((x) => x.w);
  const w = toks.indexOf('will');
  const unit = act.items.slice(0, i).reduce((n, it) => n + it.errors.length, 0);
  const s = (a, b, v) => correct.score(act, { picks: [{ item: i, start: a, end: b, value: v }] })[unit];
  assert.equal(s(w, w + 2, 'will help'), true);
  assert.equal(s(w, w + 2, 'is helping'), true);
  assert.equal(s(w + 1, w + 2, 'help'), true);
  assert.equal(s(w, w + 2, 'will helps'), false);
  assert.equal(s(w, w + 2, 'will be help'), false);
  assert.equal(s(w + 1, w + 2, 'will help'), false);
});

test('drag types end a drag on lost pointer capture and never stay locked by a lost pointerup (system M3 / T2b)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  for (const f of ['match.js', 'sort.js', 'dragfill.js', 'order.js']) {
    const src = fs.readFileSync(path.join(__dirname, '../js/activities/types', f), 'utf8');
    assert.match(src, /addEventListener\('lostpointercapture', onLost\)/, f + ' listens for lostpointercapture');
    assert.match(src, /removeEventListener\('lostpointercapture', onLost\)/, f + ' removes it in endDrag');
    // a new press of the same pointer means its pointerup was lost: drop the stale drag first
    assert.match(src, /if \(drag && drag\.id === e\.pointerId\) onCancel\(e\);/, f + ' resets a stale drag');
    // only a capture lost by the element that holds it ends the drag (lostpointercapture bubbles)
    const own = f === 'order.js' ? 'drag.list' : 'drag.src';
    assert.ok(src.includes('function onLost(e) { if (K.ownCaptureLost(drag, e, ' + own + ')) onCancel(e); }'), f + ' guards onLost by target');
  }
});

test('ownCaptureLost: a lostpointercapture bubbling up from a child (touch capture moving to the list) does not end the drag (final re-review N1)', () => {
  const K = globalThis.EB.typeKit;
  const list = { name: 'ol' }, chip = { name: 'chip' };
  const drag = { id: 7, list, src: list };
  // touch: implicit capture on the chip moves to the list when the drag starts -> the chip loses it, the event bubbles to the list
  assert.equal(K.ownCaptureLost(drag, { pointerId: 7, target: chip }, list), false);
  // the list itself loses capture (genuinely lost) -> cancel
  assert.equal(K.ownCaptureLost(drag, { pointerId: 7, target: list }, list), true);
  // another pointer, or no drag in progress
  assert.equal(K.ownCaptureLost(drag, { pointerId: 8, target: list }, list), false);
  assert.equal(K.ownCaptureLost(null, { pointerId: 7, target: list }, list), false);
});

test('correct: a null or junk pick in saved state is ignored, never throws (system M2)', () => {
  const act = { id: 'c', type: 'correct', items: [{ text: 'He go home.', errors: [{ wrong: 'go', accept: ['goes'] }] }] };
  const state = { picks: [null, 5, 'x', { item: 0, start: 1, end: 1, value: 'goes' }] };
  assert.deepEqual(correct.score(act, state), [true]);
  assert.deepEqual(correct.score(act, { picks: [null] }), [false]);
  assert.doesNotThrow(() => correct.clearWrong(act, state, [false]));
});
