// Pure part of the Answers panel: activity -> answer rows (no DOM needed).
// Run: node --test site/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const panel = require('../js/reader/answers-panel.js');
const rows = panel.rows;

test('exports rows() and heading() and registers EB.answersPanel', () => {
  assert.equal(typeof rows, 'function');
  assert.equal(typeof panel.heading, 'function');
  assert.equal(globalThis.EB.answersPanel.rows, rows);
});

test('single: letter + option text, question as prompt, explain kept', () => {
  const act = {
    id: 'x', type: 'single', items: [
      { q: 'What present do students from India get?', options: ['tablet', 'umbrella', 'ice-cream'], answer: 1, explain: 'The monsoon starts then.' },
      { q: 'Who gets flowers?', options: ['teachers', 'parents'], answer: 0 }
    ]
  };
  assert.deepEqual(rows(act), [
    { label: '1', prompt: 'What present do students from India get?', answer: 'b) umbrella', explain: 'The monsoon starts then.' },
    { label: '2', prompt: 'Who gets flowers?', answer: 'a) teachers' }
  ]);
});

test('typein multi-gap: every gap marked with its first form; other forms as "gap N: form"', () => {
  const act = { type: 'typein', items: [
    { prompt: 'People {{}} (die) if they {{}} (not eat).', accepts: [['die'], ['don’t eat', 'do not eat']], explain: 'Zero Conditional.' }
  ] };
  assert.deepEqual(rows(act), [{
    label: '1', answer: 'People die (die) if they don’t eat (not eat).',
    parts: [{ text: 'People ' }, { mark: 'die' }, { text: ' (die) if they ' }, { mark: 'don’t eat' }, { text: ' (not eat).' }],
    also: ['gap 2: do not eat'], explain: 'Zero Conditional.'
  }]);
});

test('single: an out-of-range answer index gives an empty answer, not a crash', () => {
  assert.deepEqual(rows({ type: 'single', items: [{ q: 'Q', options: ['x'], answer: 5 }] }),
    [{ label: '1', prompt: 'Q', answer: '' }]);
});

test('typein: gap filled with accept[0], other forms in also, parts mark the filled word', () => {
  const act = {
    type: 'typein', items: [
      { prompt: 'Students {{}} their hats.', accept: ['throw', 'toss'], explain: 'Present simple.' },
      { prompt: 'A long robe:', accept: ['gown'] }
    ]
  };
  assert.deepEqual(rows(act), [
    {
      label: '1', answer: 'Students throw their hats.',
      parts: [{ text: 'Students ' }, { mark: 'throw' }, { text: ' their hats.' }],
      also: ['toss'], explain: 'Present simple.'
    },
    {
      label: '2', answer: 'A long robe: gown',
      parts: [{ text: 'A long robe: ' }, { mark: 'gown' }]
    }
  ]);
});

test('dragfill: one row with the whole text filled, gaps numbered 1.. in text order of index', () => {
  const act = {
    type: 'dragfill', bank: ['mark', 'fill up', 'spare'],
    text: 'Timelines {{0}} with pictures that {{1}} the year.',
    answers: ['fill up', 'mark'], explain: 'Use the verbs from the box.'
  };
  assert.deepEqual(rows(act), [{
    label: '',
    answer: 'Timelines fill up with pictures that mark the year.',
    parts: [
      { text: 'Timelines ' }, { mark: 'fill up', n: 1 }, { text: ' with pictures that ' },
      { mark: 'mark', n: 2 }, { text: ' the year.' }
    ],
    explain: 'Use the verbs from the box.'
  }]);
});

test('dragfill: a gap with no answer shows an ellipsis', () => {
  const r = rows({ type: 'dragfill', text: 'A {{0}} B {{1}}', answers: ['x'] });
  assert.equal(r[0].answer, 'A x B …');
  assert.deepEqual(r[0].parts[3], { mark: '…', n: 2 });
});

test('correct: one row per error "wrong → accept[0]", label on the first error of each item, explain on the last', () => {
  const act = {
    type: 'correct', items: [
      { text: 'Meaningless school traditions instil pride.', errors: [{ wrong: 'Meaningless', accept: ['Meaningful', 'Significant'] }], explain: 'Traditions give meaning.' },
      { text: 'A Family Feast is on Halloween in May.', errors: [
        { wrong: 'Halloween', accept: ['Thanksgiving'] },
        { wrong: 'May', accept: ['November'] }
      ], explain: 'See paragraph 2.' }
    ]
  };
  assert.deepEqual(rows(act), [
    { label: '1', answer: 'Meaningless → Meaningful', also: ['Significant'], explain: 'Traditions give meaning.' },
    { label: '2', answer: 'Halloween → Thanksgiving' },
    { label: '', answer: 'May → November', explain: 'See paragraph 2.' }
  ]);
});

test('correct: an item without errors says so', () => {
  assert.deepEqual(rows({ type: 'correct', items: [{ text: 'Fine.', errors: [] }] }),
    [{ label: '1', answer: 'No mistake' }]);
});

test('open: "Sample answer" note + sample, prompt kept', () => {
  const act = { type: 'open', items: [{ prompt: 'Make a list of traditions.', sample: 'Umbrellas in India; flowers in Moldova.', explain: 'Any order.' }] };
  assert.deepEqual(rows(act), [
    { label: '1', prompt: 'Make a list of traditions.', note: 'Sample answer', answer: 'Umbrellas in India; flowers in Moldova.', explain: 'Any order.' }
  ]);
});

test('numbering "letters": rows are labelled a, b, c… like the printed list (Ex. 4, Ex. 6)', () => {
  const ty = { type: 'typein', numbering: 'letters', items: [{ prompt: '{{}} – x', accept: ['vital'] }, { prompt: '{{}} – y', accept: ['gown'] }] };
  assert.deepEqual(rows(ty).map((r) => r.label), ['a', 'b']);
  const op = { type: 'open', numbering: 'letters', items: [{ prompt: 'Q1', sample: 'A1' }, { prompt: 'Q2', sample: 'A2' }, { prompt: 'Q3', sample: 'A3' }] };
  assert.deepEqual(rows(op).map((r) => r.label), ['a', 'b', 'c']);
  const cr = { type: 'correct', numbering: 'letters', items: [{ text: 'A b.', errors: [{ wrong: 'A', accept: ['B'] }, { wrong: 'b', accept: ['c'] }] }] };
  assert.deepEqual(rows(cr).map((r) => r.label), ['a', '']);
  const si = { type: 'single', items: [{ q: 'Q', options: ['x', 'y'], answer: 1 }] };
  assert.deepEqual(rows(si).map((r) => r.label), ['1'], 'default stays numeric');
});

test('unknown type, missing items or no activity give no rows', () => {
  assert.deepEqual(rows({ type: 'mystery', items: [{}] }), []);
  assert.deepEqual(rows({ type: 'single' }), []);
  assert.deepEqual(rows(null), []);
  assert.deepEqual(rows(undefined), []);
});

test('heading: exercise label and instruction', () => {
  assert.deepEqual(panel.heading({ ex: 5, instruction: 'Read and correct.' }), { exercise: 'Exercise 5', instruction: 'Read and correct.' });
  assert.deepEqual(panel.heading({}), { exercise: '', instruction: '' });
  assert.deepEqual(panel.heading({ ex: 7, exLabel: '7b', instruction: 'List.' }), { exercise: 'Exercise 7b', instruction: 'List.' });
  assert.equal(panel.heading({ ex: 7, exLabel: '' }).exercise, 'Exercise 7');
});

test('escCloses: Esc closes the panel only when open, not already handled and no modal is open', () => {
  const esc = (o) => Object.assign({ key: 'Escape', defaultPrevented: false }, o);
  assert.equal(panel.escCloses(esc(), true, false), true);
  assert.equal(panel.escCloses(esc({ defaultPrevented: true }), true, false), false, 'already handled (e.g. activity shell)');
  assert.equal(panel.escCloses(esc(), true, true), false, 'activity window open');
  assert.equal(panel.escCloses(esc(), false, false), false, 'panel closed');
  assert.equal(panel.escCloses(esc({ key: 'Enter' }), true, false), false, 'other key');
  assert.equal(panel.escCloses(null, true, false), false);
});

test('match: one row per left item, "left → letter) right", letters for the left with numbering', () => {
  const act = {
    type: 'match', left: ['vital', 'gown'], right: ['a long robe', 'very important', 'a hat'],
    answers: [1, 0], explain: 'Definitions from the text.'
  };
  assert.deepEqual(rows(act), [
    { label: '1', answer: 'vital → b) very important' },
    { label: '2', answer: 'gown → a) a long robe', explain: 'Definitions from the text.' }
  ]);
  assert.deepEqual(rows(Object.assign({}, act, { numbering: 'letters' })).map((r) => r.label), ['a', 'b']);
  assert.deepEqual(rows({ type: 'match', left: ['x'], right: ['y'], answers: [5] }),
    [{ label: '1', answer: 'x → …' }], 'out-of-range answer does not crash');
  assert.deepEqual(rows({ type: 'match' }), []);
});

test('choice: sentence with each gap replaced by the correct option in [ ]', () => {
  const act = {
    type: 'choice', numbering: 'letters', items: [
      { text: 'Wearing uniforms {{0}} school pride.', gaps: [{ options: ['decreases', 'enhances'], answer: 1 }], explain: 'Text, line 2.' },
      { text: '{{0}} he came, {{1}} left.', gaps: [{ options: ['After', 'Before'], answer: 0 }, { options: ['we', 'they'], answer: 1 }] }
    ]
  };
  assert.deepEqual(rows(act), [
    {
      label: 'a', answer: 'Wearing uniforms [enhances] school pride.',
      parts: [{ text: 'Wearing uniforms ' }, { mark: '[enhances]' }, { text: ' school pride.' }],
      explain: 'Text, line 2.'
    },
    {
      label: 'b', answer: '[After] he came, [they] left.',
      parts: [{ mark: '[After]' }, { text: ' he came, ' }, { mark: '[they]' }, { text: ' left.' }]
    }
  ]);
  assert.deepEqual(rows({ type: 'choice', items: [{ text: 'X {{0}}', gaps: [{ options: ['a'], answer: 7 }] }] }),
    [{ label: '1', answer: 'X […]', parts: [{ text: 'X ' }, { mark: '[…]' }] }], 'bad answer does not crash');
  assert.deepEqual(rows({ type: 'choice' }), []);
});

test('multi: question as prompt, every correct option lettered and comma-joined', () => {
  const act = {
    type: 'multi', numbering: 'letters', items: [
      { q: 'Which are fruit?', options: ['apple', 'chair', 'pear', 'plum'], answers: [3, 0], explain: 'Food.' },
      { q: 'Colour?', options: ['red', 'run'], answers: [0, 9] }
    ]
  };
  assert.deepEqual(rows(act), [
    { label: 'a', prompt: 'Which are fruit?', answer: 'a) apple, d) plum', explain: 'Food.' },
    { label: 'b', prompt: 'Colour?', answer: 'a) red' }
  ]);
  assert.deepEqual(rows({ type: 'multi' }), []);
});

test('order: pieces joined in the answer order (join " " or "\\n")', () => {
  const act = {
    type: 'order', items: [
      { pieces: ['meaningful', 'Put', 'words'], answer: [1, 2, 0], join: ' ', explain: 'Imperative.' },
      { pieces: ['Then lunch.', 'First school.'], answer: [1, 0], join: '\n' },
      { pieces: ['b', 'a'], answer: [1, 0] }
    ]
  };
  assert.deepEqual(rows(act), [
    { label: '1', answer: 'Put words meaningful', explain: 'Imperative.' },
    { label: '2', answer: 'First school.\nThen lunch.' },
    { label: '3', answer: 'a b' }
  ]);
  assert.deepEqual(rows({ type: 'order', items: [{ pieces: ['x'], answer: [4] }] }),
    [{ label: '1', answer: '…' }], 'bad answer does not crash');
});

test('sort: one row per column "Column: w1, w2", explain on the last row', () => {
  const act = {
    type: 'sort', columns: ['Countable', 'Uncountable'],
    words: ['rice', 'apple', 'water', 'chair'], answers: [1, 0, 1, 0], explain: 'Can you count it?'
  };
  assert.deepEqual(rows(act), [
    { label: '', answer: 'Countable: apple, chair' },
    { label: '', answer: 'Uncountable: rice, water', explain: 'Can you count it?' }
  ]);
  assert.deepEqual(rows({ type: 'sort', columns: ['A'], words: ['x'], answers: [3] }),
    [{ label: '', answer: 'A: —' }]);
  assert.deepEqual(rows({ type: 'sort' }), []);
});

test('choice: accepted alternatives of a gap go to also (gap-numbered when an item has several gaps)', () => {
  const rows = globalThis.EB.answersPanel.rows;
  const one = rows({ type: 'choice', items: [
    { text: 'Open {{0}} 5.', gaps: [{ options: ['when', 'until', 'till'], answer: 1, accept: [1, 2] }] }
  ] });
  assert.equal(one[0].answer, 'Open [until] 5.');
  assert.deepEqual(one[0].also, ['till']);
  const two = rows({ type: 'choice', items: [
    { text: '{{0}} and {{1}}', gaps: [{ options: ['a', 'b'], answer: 0 }, { options: ['c', 'd', 'e'], answer: 0, accept: [0, 1, 2, 9] }] }
  ] });
  assert.deepEqual(two[0].also, ['gap 2: d', 'gap 2: e']);
  const none = rows({ type: 'choice', items: [{ text: '{{0}}', gaps: [{ options: ['a', 'b'], answer: 0, accept: [0] }] }] });
  assert.equal(none[0].also, undefined);
});

test('correct: alts are listed under "also" as "span → value"', () => {
  const act = { type: 'correct', items: [{ text: 'he will is helping', errors: [
    { wrong: 'is', nth: 2, accept: ['be', 'b'], alts: [{ span: 'will is', accept: ['is', '’s'] }] }] }] };
  assert.deepEqual(rows(act), [{ label: '1', answer: 'is → be', also: ['b', 'will is → is', 'will is → ’s'] }]);
});
