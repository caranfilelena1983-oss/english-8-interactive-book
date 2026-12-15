'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const uv = require('../js/reader/unitvideo.js');
const model = require('../js/reader/pages.js');

const BOOK = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'content', 'book.json'), 'utf8'));
const VIDEOS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'content', 'unit_videos.json'), 'utf8'));
const TITLE = [
  { id: 'title-a', after: 0, w: 1575, h: 2048, label: 'Title page' },
  { id: 'title-b', after: 'title-a', w: 1575, h: 2048, label: 'Title page' }
];

test('formatTime: m:ss, rounded, never negative', () => {
  assert.equal(uv.formatTime(65), '1:05');
  assert.equal(uv.formatTime(59.6), '1:00');
  assert.equal(uv.formatTime(7), '0:07');
  assert.equal(uv.formatTime(-3), '0:00');
  assert.equal(uv.formatTime('x'), '0:00');
});

test('titleSize: short titles at full size, long ones smaller so they stay on one line', () => {
  assert.equal(uv.titleSize('Our Planet'), 8.6);
  assert.equal(uv.titleSize('Home and Family'), 8.6);
  assert.equal(uv.titleSize('The Way to Success'), 7.78);
  assert.equal(uv.titleSize('Discovering the World'), 6.67);
  assert.equal(uv.titleSize(''), 8.6);
});

test('questionSize: every committed question fits its box on one line', () => {
  assert.equal(uv.questionSize('What is your goal?'), 3.7);
  assert.equal(uv.questionSize('Do you always check what you read online?'), 3.17);
  for (const v of VIDEOS) {
    // bold italic Georgia: a character is about 0.53 em wide on average; the box holds 77 em
    assert.ok(v.question.length * 0.53 * uv.questionSize(v.question) <= 77, v.question);
  }
});

test('the committed list has one video for each of the six units, on the first page of the unit', () => {
  const units = BOOK.toc.filter((t) => t.level === 1 && /^UNIT \d+$/.test(t.title));
  assert.equal(units.length, 6);
  assert.deepEqual(VIDEOS.map((v) => [v.unit, v.page]), units.map((t, i) => [i + 1, t.page]));
  for (const v of VIDEOS) {
    assert.equal(v.src, 'video/unit' + v.unit + '.mp4');
    assert.equal(v.poster, 'video/unit' + v.unit + '.jpg');
    assert.match(v.color, /^#[0-9a-f]{6}$/);
    assert.ok(v.duration >= 55 && v.duration <= 80, 'unit ' + v.unit + ' lasts ' + v.duration + ' s');
    assert.equal(v.values.length, 3);
    assert.ok(v.question.endsWith('?'));
  }
});

test('descriptors: one page "unit-N" right before the first page of the unit, sized like it', () => {
  const d = uv.descriptors(VIDEOS, BOOK.pages);
  assert.deepEqual(d.map((x) => [x.id, x.after, x.group, x.label]), [
    ['unit-1', 5, 6, 'Unit 1 video'], ['unit-2', 24, 25, 'Unit 2 video'], ['unit-3', 40, 41, 'Unit 3 video'],
    ['unit-4', 59, 60, 'Unit 4 video'], ['unit-5', 75, 76, 'Unit 5 video'], ['unit-6', 94, 95, 'Unit 6 video']
  ]);
  for (const x of d) {
    assert.equal(x.w, 1575);
    assert.equal(x.h, 2048);
    assert.equal(x.tocTitle, 'Intro video');
    assert.equal(x.solo, true);
    assert.equal(typeof x.render, 'function');
  }
});

test('descriptors skip broken entries, repeated units and pages the book does not have', () => {
  const ok = { unit: 1, title: 'A', page: 6, src: 'video/unit1.mp4' };
  assert.deepEqual(uv.descriptors(null, BOOK.pages), []);
  assert.deepEqual(uv.descriptors([ok], []), []);
  const d = uv.descriptors([ok, ok, { unit: 2, title: 'B', page: 999, src: 'x.mp4' }, { unit: 3, page: 41, src: 'x.mp4' },
    { unit: 4, title: 'D', page: 60, src: '' }, null], BOOK.pages);
  assert.deepEqual(d.map((x) => x.id), ['unit-1']);
});

test('in the page model the video pages never move a printed page to the other side', () => {
  const m = model.create(BOOK.pages, TITLE.concat(uv.descriptors(VIDEOS, BOOK.pages)));
  for (let u = 1; u <= 6; u++) {                                      // always a sheet of its own
    assert.deepEqual(m.viewFor('unit-' + u, true), ['unit-' + u]);
    assert.deepEqual(m.viewFor('unit-' + u, false), ['unit-' + u]);
  }
  assert.deepEqual(m.viewFor(6, true), [6, 7]);
  assert.deepEqual(m.viewFor(5, true), [4, 5]);
  assert.deepEqual(m.viewFor(24, true), [24]);                        // unit 2 starts on an odd page:
  assert.deepEqual(m.viewFor(25, true), [25]);                        // 24, the video and 25 each alone
  assert.deepEqual(m.viewFor(26, true), [26, 27]);
  assert.equal(m.after([24]), 'unit-2');
  assert.equal(m.after(['unit-2']), 25);
  assert.equal(m.before([25]), 'unit-2');
  for (const p of BOOK.pages) {
    const v = m.viewFor(p.n, true);
    if (p.n >= 2 && v.length === 2) assert.equal(v.indexOf(p.n), p.n % 2, 'page ' + p.n);
  }
  assert.equal(m.resolve(25), 25);
  assert.equal(m.label(['unit-2']), 'Unit 2 video');
  assert.equal(m.after([4, 5]), 'unit-1');
});

test('lessonsFor: the lessons of the unit that starts on that page, with the progress test last', () => {
  const l1 = uv.lessonsFor(BOOK.toc, 6);
  assert.deepEqual(l1.map((x) => [x.n, x.page]), [[1, 6], [2, 9], [3, 12], [4, 15], [5, 18], [6, 21], [null, 24]]);
  assert.equal(l1[0].title, 'SCHOOL TRADITIONS AROUND THE WORLD');
  assert.equal(l1[6].title, 'PROGRESS TEST');
  assert.equal(uv.lessonsFor(BOOK.toc, 25).length, 6);                // five lessons + the test
  assert.deepEqual(uv.lessonsFor(BOOK.toc, 7), []);
  assert.deepEqual(uv.lessonsFor(BOOK.toc, 114), []);                 // "Transcripts" is not a unit
  assert.deepEqual(uv.lessonsFor(null, 6), []);
});

test('index.html loads unitvideo.js after the title page and before the reader, with its stylesheet', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script[^>]*\ssrc="([^"?]+)(?:\?v=[0-9a-f]+)?"/g)].map((m) => m[1]);
  const i = scripts.indexOf('js/reader/unitvideo.js');
  assert.ok(i > scripts.indexOf('js/reader/titlepage.js'), 'after titlepage.js (title pages are listed first)');
  assert.ok(i < scripts.indexOf('js/reader/reader.js'), 'before reader.js (EB.extraPages)');
  assert.match(html, /href="css\/unitvideo\.css(\?v=[0-9a-f]+)?"/);
});
