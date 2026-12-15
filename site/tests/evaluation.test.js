'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ev = require('../js/reader/evaluation.js');

const FB = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'content', 'feedback-final.json'), 'utf8'));
const S = ev.scaleOf(FB);
const PAGES = [127, 128, 129].map((n) => ({ n, img: 'pages/p' + n + '.jpg', w: 1575, h: 2048 }));

test('the final questionnaire: the owner\'s letter verbatim, four areas, SC1-SC4 before and after', () => {
  assert.equal(FB.formTitle, 'Evaluation of the Interactive Digital Adaptation — English 8');
  assert.equal(FB.formSubtitle, 'Curriculum Alignment | Competence Development | Educational Effectiveness | Practical Applicability');
  assert.match(FB.formDescription, /^Dear Colleagues,\n\nThis questionnaire aims to evaluate the methodological value/);
  assert.match(FB.formDescription, /Please provide objective feedback based on your classroom experience, observations and available assessment results\.$/);
  const pp = FB.questions.filter((q) => q.kind === 'prepost');
  assert.deepEqual(pp.map((q) => [q.short, q.title, q.help]), [
    ['SC1', 'SC1. Linguistic Competence', 'Vocabulary, grammar and linguistic accuracy'],
    ['SC2', 'SC2. Sociolinguistic Competence', 'Appropriate language use in social situations'],
    ['SC3', 'SC3. Pragmatic Competence', 'Coherent communication in familiar contexts'],
    ['SC4', 'SC4. Pluricultural and Intercultural Competence', 'Cultural awareness and intercultural communication']]);
  assert.deepEqual(FB.questions.filter((q) => q.kind === 'section').map((q) => q.title.replace(/^SECTION \d\. /, '')),
    ['CURRICULUM ALIGNMENT', 'COMPETENCE DEVELOPMENT', 'EDUCATIONAL EFFECTIVENESS', 'PRACTICAL APPLICABILITY']);
});

test('items: a before/after question gives two ratings without N/A, named like the Google Form items', () => {
  const it = ev.items(FB);
  const sc1 = it.filter((x) => x.prepost === 'sc1');
  assert.deepEqual(sc1.map((x) => [x.id, x.title, x.noNA]), [
    ['sc1_before', 'SC1. Linguistic Competence — Before implementation', true],
    ['sc1_after', 'SC1. Linguistic Competence — After implementation', true]]);
  assert.ok(!it.some((x) => x.kind === 'section'));
  assert.equal(it.find((x) => x.id === 'ca1').section, 'SECTION 1. CURRICULUM ALIGNMENT');
  assert.equal(it.find((x) => x.id === 'teacher').required, false);
});

test('optionText gives the exact drop-down text of the Google Form', () => {
  assert.equal(ev.optionText(S, 1), '1 — Very low');
  assert.equal(ev.optionText(S, 7), '7');
  assert.equal(ev.optionText(S, 10), '10 — Very high');
  assert.equal(ev.optionText(S, 'N/A'), 'N/A — Insufficient evidence to assess');
});

test('progress: after minus before, in points; missing side -> null', () => {
  assert.deepEqual(ev.progress(5, 7), { value: 2, text: '+2 points', sign: 'up' });
  assert.deepEqual(ev.progress(6, 5), { value: -1, text: '−1 point', sign: 'down' });
  assert.deepEqual(ev.progress(4, 4), { value: 0, text: '0 points', sign: 'same' });
  assert.equal(ev.progress(null, 7), null);
});

function full() {
  const a = { district: 'Comrat', locality: 'Congaz', teacher: 'Ana', comment: 'Good & useful' };
  ev.items(FB).forEach((it) => { if (it.kind === 'scale') a[it.id] = it.side === 'before' ? 5 : it.side === 'after' ? 10 : 8; });
  a.ca2 = 'N/A';
  return a;
}

test('missing: every required rating, the district and the locality; N/A counts only where allowed', () => {
  assert.deepEqual(ev.missing(FB, full()), []);
  const a = full();
  delete a.district;
  a.locality = '   ';            // typed by the teacher: blanks do not count
  a.sc2_after = 'N/A';          // no N/A for the competences
  a.ee1 = 11;
  a.teacher = '';               // optional
  assert.deepEqual(ev.missing(FB, a), ['District', 'Locality', 'SC2 (after implementation)', 'Motivation and participation']);
  assert.equal(ev.missing(FB, {}).length, ev.items(FB).filter((x) => x.required).length);
});

test('prefillUrl: the Google Form with every answer filled in by entry id; no link -> ""', () => {
  const fb = Object.assign({}, FB, { formUrl: 'https://docs.google.com/forms/d/e/X/viewform',
    entries: { district: 'entry.1', locality: 'entry.8', teacher: 'entry.2', ca1: 'entry.3', ca2: 'entry.4', sc1_before: 'entry.5',
      sc1_after: 'entry.6', comment: 'entry.7' } });
  const u = new URL(ev.prefillUrl(fb, full()));
  assert.equal(u.origin + u.pathname, 'https://docs.google.com/forms/d/e/X/viewform');
  assert.equal(u.searchParams.get('usp'), 'pp_url');
  assert.equal(u.searchParams.get('entry.1'), 'Comrat');
  assert.equal(u.searchParams.get('entry.2'), 'Ana');
  assert.equal(u.searchParams.get('entry.8'), 'Congaz');
  assert.equal(u.searchParams.get('entry.3'), '8');
  assert.equal(u.searchParams.get('entry.4'), 'N/A — Insufficient evidence to assess');
  assert.equal(u.searchParams.get('entry.5'), '5');
  assert.equal(u.searchParams.get('entry.6'), '10 — Very high');
  assert.equal(u.searchParams.get('entry.7'), 'Good & useful');
  assert.equal(ev.prefillUrl(Object.assign({}, fb, { formUrl: '' }), full()), '');
  assert.equal(ev.prefillUrl(Object.assign({}, fb, { formUrl: 'javascript:alert(1)' }), full()), '');
});

test('the committed content has a live form link and an entry id for every answerable item', () => {
  assert.match(FB.formUrl, /^https:\/\/docs\.google\.com\/forms\/d\/e\/[\w-]+\/viewform$/);
  for (const it of ev.items(FB)) assert.match(FB.entries[it.id] || '', /^entry\.\d+$/, it.id);
});

test('descriptors: the questionnaire on full pages after the last printed page, in a chain, sized like it', () => {
  const d = ev.descriptors(FB, PAGES);
  const n = FB.pages.length;
  assert.equal(d.length, n);
  assert.deepEqual(d.map((x) => x.id), ['final-evaluation'].concat(FB.pages.slice(1).map((_, i) => 'final-evaluation-' + (i + 2))));
  assert.deepEqual(d.map((x) => x.after), [129].concat(d.slice(0, -1).map((x) => x.id)));
  assert.ok(d.every((x) => x.w === 1575 && x.h === 2048 && x.label === 'Final evaluation' && typeof x.render === 'function'));
});

test('the page plan places every question exactly once, the letter first and the send panel last', () => {
  const placed = FB.pages.flat().filter((b) => !['intro', 'who', 'chart', 'send'].includes(b));
  assert.deepEqual(placed.slice().sort(), FB.questions.map((q) => q.id).sort());
  assert.deepEqual(FB.pages[0], ['intro']);
  assert.equal(FB.pages[FB.pages.length - 1][0], 'who');
  assert.equal(FB.pages[FB.pages.length - 1].slice(-1)[0], 'send');
  assert.ok(FB.pages.flat().includes('chart'));
  assert.deepEqual(ev.plan({}), [['intro', 'who', 'all', 'send']]);
});

test('descriptors: no questionnaire or no pages -> nothing', () => {
  assert.deepEqual(ev.descriptors(null, PAGES), []);
  assert.deepEqual(ev.descriptors(FB, []), []);
});
