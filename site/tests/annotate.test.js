// Pure helpers of annotation tools, bookmarks and timer. Run: node --test site/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../js/reader/annotate.js');
const B = require('../js/reader/bookmarks.js');
const T = require('../js/reader/timer.js');

test('normalizePoint maps client coords to 0-1 of the page box, clamped', () => {
  const box = { left: 100, top: 50, width: 400, height: 800 };
  assert.deepEqual(A.normalizePoint(300, 450, box), [0.5, 0.5]);
  assert.deepEqual(A.normalizePoint(0, 9999, box), [0, 1]);
});

test('strokeHitsPoint: near a segment hits, far misses, single-point stroke works', () => {
  const s = { points: [[0.1, 0.1], [0.5, 0.1]] };
  assert.equal(A.strokeHitsPoint(s, [0.3, 0.12], 0.03), true);
  assert.equal(A.strokeHitsPoint(s, [0.3, 0.3], 0.03), false);
  assert.equal(A.strokeHitsPoint(s, [0.6, 0.1], 0.03), false);
  assert.equal(A.strokeHitsPoint({ points: [[0.2, 0.2]] }, [0.21, 0.2], 0.02), true);
});

test('eraser radius is aspect-corrected (x and y are fractions of different lengths)', () => {
  const s = { points: [[0.5, 0.5], [0.5, 0.5]] };
  // aspect = h/w = 2: 0.02 in y is twice as far (in page-width units) as 0.02 in x
  assert.equal(A.strokeHitsPoint(s, [0.5, 0.52], 0.03, 2), false);
  assert.equal(A.strokeHitsPoint(s, [0.52, 0.5], 0.03, 2), true);
});

test('toggleBookmark adds sorted, removes, never duplicates, does not mutate', () => {
  const a = [7, 3];
  assert.deepEqual(B.toggleBookmark(a, 5), [3, 5, 7]);
  assert.deepEqual(B.toggleBookmark([3, 5, 7], 5), [3, 7]);
  assert.deepEqual(B.toggleBookmark([3, 3], 3), []);
  assert.deepEqual(a, [7, 3]);
});

test('lessonForPage finds the lesson (level-2 toc entry) containing the page', () => {
  const toc = [{ level: 1, title: 'UNIT 1', page: 6 },
    { level: 2, title: 'UNIT 1. Lesson 1. SCHOOL TRADITIONS', page: 6 },
    { level: 2, title: 'UNIT 1. Lesson 2. WHAT SHOULD I WEAR?', page: 9 },
    { level: 1, title: 'TRANSCRIPTS', page: 114 }];
  assert.equal(B.lessonForPage(toc, 7), 'UNIT 1. Lesson 1. SCHOOL TRADITIONS');
  assert.equal(B.lessonForPage(toc, 9), 'UNIT 1. Lesson 2. WHAT SHOULD I WEAR?');
  assert.equal(B.lessonForPage(toc, 3), '');
  assert.equal(B.lessonForPage(toc, 115), '');
});

test('formatTimer -> mm:ss', () => {
  assert.equal(T.formatTimer(0), '00:00');
  assert.equal(T.formatTimer(5), '00:05');
  assert.equal(T.formatTimer(65), '01:05');
  assert.equal(T.formatTimer(59 * 60 + 59), '59:59');
  assert.equal(T.formatTimer(-3), '00:00');
});

test('clampField keeps minutes/seconds in 0-59 (wrapping off)', () => {
  assert.equal(T.clampField(-1), 0);
  assert.equal(T.clampField(60), 59);
  assert.equal(T.clampField('12'), 12);
});

test('shouldStartStroke ignores a new pointer while a stroke is in progress', () => {
  const down = { pointerType: 'touch', button: 0 };
  assert.equal(A.shouldStartStroke(null, down), true);
  assert.equal(A.shouldStartStroke({ id: 1 }, down), false);
  assert.equal(A.shouldStartStroke(null, { pointerType: 'mouse', button: 2 }), false);
});

test('timerEscHandles: Escape shrinks the big timer widget whenever it shows (topmost layer), unless taken', () => {
  const esc = { key: 'Escape', defaultPrevented: false };
  assert.equal(T.timerEscHandles(esc, true), true);
  assert.equal(T.timerEscHandles(esc, false), false, 'chip or closed: Esc is for other layers');
  assert.equal(T.timerEscHandles({ key: 'Esc', defaultPrevented: false }, true), true);
  assert.equal(T.timerEscHandles({ key: 'Escape', defaultPrevented: true }, true), false);
  assert.equal(T.timerEscHandles({ key: 'a', defaultPrevented: false }, true), false);
});

test('shrinkOnPointer: a press outside the big widget (not on the Timer button or chip) shrinks it to the chip', () => {
  assert.equal(T.shrinkOnPointer(true, false, false), true);
  assert.equal(T.shrinkOnPointer(true, true, false), false, 'inside the widget');
  assert.equal(T.shrinkOnPointer(true, false, true), false, 'the Timer button / chip handle themselves');
  assert.equal(T.shrinkOnPointer(false, false, false), false, 'big widget not showing');
});

test('timer exposes minimize() (the activity window calls it on open)', () => {
  assert.equal(typeof T.minimize, 'function');
  assert.doesNotThrow(() => T.minimize());
  const fs = require('node:fs');
  const path = require('node:path');
  const shellSrc = fs.readFileSync(path.join(__dirname, '../js/activities/shell.js'), 'utf8');
  assert.match(shellSrc, /EB\.timer\.minimize\(\)/);
});

test('targetLabel names the page an action applies to', () => {
  assert.equal(A.targetLabel('Undo', 7), 'Undo (page 7)');
  assert.equal(A.targetLabel('Undo', null), 'Undo');
});

test('finishStroke returns the stroke to save, or null when there is none', () => {
  const stroke = { tool: 'pen', points: [[0.1, 0.1]] };
  assert.equal(A.finishStroke({ id: 1, stroke }), stroke);
  assert.equal(A.finishStroke({ id: 1 }), null);            // eraser gesture
  assert.equal(A.finishStroke({ stroke: { points: [] } }), null);
  assert.equal(A.finishStroke(null), null);
});

test('strokesToPaint never yields undefined (eraser gesture has no stroke)', () => {
  const saved = [{ points: [[0, 0]] }];
  assert.deepEqual(A.strokesToPaint(saved, { page: 6 }, 6), saved);
  assert.equal(A.strokesToPaint(saved, null, 6).length, 1);
  const live = { points: [[1, 1]] };
  assert.equal(A.strokesToPaint(saved, { page: 6, stroke: live }, 6).length, 2);
  assert.equal(A.strokesToPaint(saved, { page: 7, stroke: live }, 6).length, 1);
  assert.notEqual(A.strokesToPaint(saved, null, 6), saved);
});

test('clampChip: the running timer chip is kept fully on screen when dragged', () => {
  assert.deepEqual(T.clampChip(-20, 50, 150, 44, 375, 812), { x: 0, y: 50 });
  assert.deepEqual(T.clampChip(300, 900, 150, 44, 375, 812), { x: 225, y: 768 });
  assert.deepEqual(T.clampChip(10, 10, 500, 44, 375, 812), { x: 0, y: 10 }, 'wider than the screen: left edge');
});

test('normalizePoint rounds to 4 decimals so stored ink stays small (system I5)', () => {
  const box = { left: 0, top: 0, width: 3, height: 7 };
  const [x, y] = A.normalizePoint(1, 1, box);
  assert.equal(x, 0.3333);
  assert.equal(y, 0.1429);
  assert.ok(JSON.stringify([x, y]).length <= 15);
});

test('farEnough: a move point is stored only after about 0.0015 of the page', () => {
  assert.equal(A.farEnough([0.5, 0.5], [0.5005, 0.5005]), false);
  assert.equal(A.farEnough([0.5, 0.5], [0.501, 0.5006]), true);
  assert.equal(A.farEnough([0.5, 0.5], [0.4984, 0.5]), true);
});

test('canvasPointerDown: a drawing tool always claims the pointer, even a second finger or palm (system I4)', () => {
  const touch = { pointerType: 'touch', button: 0 };
  assert.deepEqual(A.canvasPointerDown('pointer', null, touch), { claim: false, start: false });
  assert.deepEqual(A.canvasPointerDown('pen', null, touch), { claim: true, start: true });
  // already drawing: the second finger is swallowed (no page swipe) but starts nothing
  assert.deepEqual(A.canvasPointerDown('pen', { id: 1 }, touch), { claim: true, start: false });
  assert.deepEqual(A.canvasPointerDown('highlighter', null, { pointerType: 'mouse', button: 2 }), { claim: true, start: false });
});

test('reader: no page swipe while a drawing tool is on (eb-tool-draw), wherever the finger lands', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '../js/reader/reader.js'), 'utf8');
  assert.match(src, /function drawToolOn\(\)[\s\S]*?eb-tool-draw/);
  assert.match(src, /!drawToolOn\(\)\s*&&[^\n]*SWIPE_PX/);
});

test('bookmarks: hereRow is the list toggle for the current page (opening the list toggles nothing, system I2)', () => {
  assert.deepEqual(B.hereRow([3, 12], 12), { page: 12, on: true, text: 'Remove bookmark on p. 12' });
  assert.deepEqual(B.hereRow([3], 12), { page: 12, on: false, text: 'Bookmark this page (p. 12)' });
  assert.equal(B.hereRow([3], null), null);
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '../js/reader/bookmarks.js'), 'utf8');
  const click = /btn\.addEventListener\('click', function \(\) \{([\s\S]*?)\n    \}\);/.exec(src);
  assert.ok(click, 'top-bar click handler found');
  assert.doesNotMatch(click[1], /toggleBookmark/, 'the top-bar button only opens/closes the list');
});

test('timer key handling stops the activity window (same document capture target) from also taking Esc/Tab', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '../js/reader/timer.js'), 'utf8');
  assert.equal((src.match(/stopImmediatePropagation\(\)/g) || []).length, 2);
  assert.match(src, /document\.addEventListener\('keydown', function \(e\) \{[\s\S]*?\}, true\);/);
});

test('pageKey: printed pages are numbers, virtual pages (the title page) keep their id', () => {
  assert.equal(A.pageKey('12'), 12);
  assert.equal(A.pageKey('0'), 0);
  assert.equal(A.pageKey('title-a'), 'title-a');
});

test('targetLabel names a virtual page as the title page', () => {
  assert.equal(A.targetLabel('Undo', 'title-a'), 'Undo (title page)');
  assert.equal(A.pageName('title-b'), 'Title page');
  assert.equal(A.pageName(7), 'Page 7');
  assert.equal(A.pageName('unit-3'), 'Unit 3 video page');
});
