'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const model = require('../js/reader/pages.js');

function book(last) {
  const pages = [];
  for (let n = 0; n <= last; n++) pages.push({ n, img: 'pages/p' + String(n).padStart(3, '0') + '.jpg', w: 1575, h: 2048 });
  return pages;
}
const ONE = [{ id: 'title', after: 0, w: 1575, h: 2048, label: 'Title page' }];
const TWO = [
  { id: 'title-a', after: 0, w: 1575, h: 2048, label: 'Title page' },
  { id: 'title-b', after: 'title-a', w: 1575, h: 2048, label: 'Title page' }
];

test('no extra pages: the order is the printed pages, pairing as before (cover, p1 alone, even|odd)', () => {
  const m = model.create(book(7), []);
  assert.deepEqual(m.order, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(m.viewFor(0, true), [0]);
  assert.deepEqual(m.viewFor(1, true), [1]);
  assert.deepEqual(m.viewFor(2, true), [2, 3]);
  assert.deepEqual(m.viewFor(3, true), [2, 3]);
  assert.deepEqual(m.viewFor(7, true), [6, 7]);
  assert.deepEqual(m.viewFor(5, false), [5]);
});

test('odd last printed page shows alone in a spread', () => {
  const m = model.create(book(6), []);
  assert.deepEqual(m.viewFor(6, true), [6]);
});

test('two title pages go right after the cover and pair with each other; p1 stays alone', () => {
  const m = model.create(book(5), TWO);
  assert.deepEqual(m.order, [0, 'title-a', 'title-b', 1, 2, 3, 4, 5]);
  assert.deepEqual(m.viewFor(0, true), [0]);
  assert.deepEqual(m.viewFor('title-a', true), ['title-a', 'title-b']);
  assert.deepEqual(m.viewFor('title-b', true), ['title-a', 'title-b']);
  assert.deepEqual(m.viewFor(1, true), [1]);
  assert.deepEqual(m.viewFor(2, true), [2, 3]);
  assert.deepEqual(m.viewFor('title-b', false), ['title-b']);
});

test('one title page pairs with p1 as [title | p1]', () => {
  const m = model.create(book(5), ONE);
  assert.deepEqual(m.order, [0, 'title', 1, 2, 3, 4, 5]);
  assert.deepEqual(m.viewFor('title', true), ['title', 1]);
  assert.deepEqual(m.viewFor(1, true), ['title', 1]);
  assert.deepEqual(m.viewFor(2, true), [2, 3]);
});

test('next / previous follow the order across the title pages (spread and single)', () => {
  const m = model.create(book(5), TWO);
  assert.equal(m.after([0]), 'title-a');
  assert.equal(m.after(['title-a', 'title-b']), 1);
  assert.equal(m.before([1]), 'title-b');
  assert.equal(m.before(['title-a', 'title-b']), 0);
  assert.equal(m.before([0]), null);
  assert.equal(m.after([4, 5]), null);
  assert.equal(m.after(['title-a']), 'title-b');
  assert.equal(m.before(['title-b']), 'title-a');
});

test('get() gives size and image for printed pages, the descriptor for virtual ones', () => {
  const m = model.create(book(3), TWO);
  assert.deepEqual(m.get(2), { key: 2, w: 1575, h: 2048, img: 'pages/p002.jpg', virtual: null });
  const v = m.get('title-a');
  assert.equal(v.key, 'title-a');
  assert.equal(v.w, 1575);
  assert.equal(v.img, null);
  assert.equal(v.virtual.label, 'Title page');
  assert.equal(m.get(99), null);
  assert.equal(m.get('nope'), null);
});

test('resolve: printed numbers (also numeric strings) and virtual ids; anything else is null', () => {
  const m = model.create(book(5), TWO);
  assert.equal(m.resolve(3), 3);
  assert.equal(m.resolve('3'), 3);
  assert.equal(m.resolve(2.6), 3);
  assert.equal(m.resolve('title-a'), 'title-a');
  assert.equal(m.resolve(99), null);
  assert.equal(m.resolve('99'), null);
  assert.equal(m.resolve('cover'), null);
  assert.equal(m.resolve(null), null);
  assert.equal(m.resolve(undefined), null);
  assert.equal(m.resolve(NaN), null);
});

test('printed page numbers stay the go-to-page targets: virtual pages never shift them', () => {
  const m = model.create(book(5), TWO);
  assert.equal(m.resolve(1), 1);
  assert.equal(m.get(1).img, 'pages/p001.jpg');
  assert.deepEqual(m.printed(['title-a', 'title-b']), []);
  assert.deepEqual(m.printed(['title', 1]), [1]);
  assert.equal(m.firstPrinted, 0);
  assert.equal(m.lastPrinted, 5);
});

test('index() orders keys for direction and contents highlighting', () => {
  const m = model.create(book(5), TWO);
  assert.ok(m.index('title-a') > m.index(0));
  assert.ok(m.index('title-b') < m.index(1));
  assert.equal(m.index('missing'), -1);
});

test('label: Cover, Title page, p. N, pp. a–b, and a mixed spread', () => {
  const m2 = model.create(book(5), TWO);
  assert.equal(m2.label([0]), 'Cover');
  assert.equal(m2.label(['title-a', 'title-b']), 'Title page');
  assert.equal(m2.label(['title-b']), 'Title page');
  assert.equal(m2.label([1]), 'p. 1');
  assert.equal(m2.label([2, 3]), 'pp. 2–3');
  const m1 = model.create(book(5), ONE);
  assert.equal(m1.label(['title', 1]), 'Title page · p. 1');
  assert.equal(m1.label([]), '');
});

test('backTarget pops history entries that are already on screen, works with virtual keys', () => {
  const m = model.create(book(9), TWO);
  let h = [0, 'title-b', 4];
  // now on [4,5] -> 4 is the same view, skipped; title-b is the target
  assert.equal(m.backTarget(h, [4, 5], true), 'title-b');
  assert.deepEqual(h, [0]);
  h = ['title-a'];
  assert.equal(m.backTarget(h, ['title-a', 'title-b'], true), null);
  assert.deepEqual(h, []);
  h = ['title-a'];
  assert.equal(m.backTarget(h, ['title-b'], false), 'title-a');
});

test('neighbours: printed pages next to the view for preloading (virtual pages skipped)', () => {
  const m = model.create(book(9), TWO);
  assert.deepEqual(m.neighbours([0], 2), [1, 2]);
  assert.deepEqual(m.neighbours([1], 2), [0, 2, 3]);
  assert.deepEqual(m.neighbours([4, 5], 2), [2, 3, 6, 7]);
});

test('an extra page whose anchor is missing goes first; duplicate or bad ids are ignored', () => {
  const m = model.create(book(2), [
    { id: 'x', after: 'nowhere', w: 10, h: 20, label: 'X' },
    { id: 'x', after: 0, w: 10, h: 20, label: 'dup' },
    { id: 7, after: 0, w: 10, h: 20, label: 'numeric id' },
    { id: '12', after: 0, w: 10, h: 20, label: 'numeric string id' }
  ]);
  assert.deepEqual(m.order, ['x', 0, 1, 2]);
});

const VIDEO = (id, after) => ({ id, after, w: 1575, h: 2048, label: id === 'unit-1' ? 'Unit 1 video' : 'Unit 2 video' });

test('a video page before an even page is shown alone; the printed spreads around it stay', () => {
  const m = model.create(book(9), TWO.concat([VIDEO('unit-1', 5)]));
  assert.deepEqual(m.order, [0, 'title-a', 'title-b', 1, 2, 3, 4, 5, 'unit-1', 6, 7, 8, 9]);
  assert.deepEqual(m.viewFor(5, true), [4, 5]);
  assert.deepEqual(m.viewFor('unit-1', true), ['unit-1']);
  assert.deepEqual(m.viewFor(6, true), [6, 7]);
  assert.deepEqual(m.viewFor(7, true), [6, 7]);
  assert.equal(m.after([4, 5]), 'unit-1');
  assert.equal(m.after(['unit-1']), 6);
  assert.equal(m.before([6, 7]), 'unit-1');
  assert.equal(m.label(['unit-1']), 'Unit 1 video');
  assert.deepEqual(m.viewFor('unit-1', false), ['unit-1']);
});

test('a video page before an odd page takes the left side next to it; the even page before stands alone', () => {
  const m = model.create(book(9), TWO.concat([VIDEO('unit-2', 6)]));
  assert.deepEqual(m.viewFor(4, true), [4, 5]);
  assert.deepEqual(m.viewFor(6, true), [6]);
  assert.deepEqual(m.viewFor('unit-2', true), ['unit-2', 7]);
  assert.deepEqual(m.viewFor(7, true), ['unit-2', 7]);
  assert.deepEqual(m.viewFor(8, true), [8, 9]);
  assert.equal(m.after([6]), 'unit-2');
  assert.equal(m.after(['unit-2', 7]), 8);
  assert.equal(m.before(['unit-2', 7]), 6);
  assert.equal(m.label(['unit-2', 7]), 'Unit 2 video · p. 7');
  assert.deepEqual(m.printed(['unit-2', 7]), [7]);
  assert.deepEqual(m.neighbours(['unit-2', 7], 2), [5, 6, 8, 9]);
});

test('video pages keep every printed page on its own side (even left, odd right)', () => {
  const m = model.create(book(13), TWO.concat([VIDEO('unit-1', 5), VIDEO('unit-2', 10)]));
  for (let n = 2; n <= 13; n++) {
    const v = m.viewFor(n, true);
    if (v.length === 2) assert.equal(v.indexOf(n), n % 2, 'page ' + n + ' in ' + JSON.stringify(v));
  }
  assert.deepEqual(m.viewFor(11, true), ['unit-2', 11]);
  assert.deepEqual(m.viewFor(10, true), [10]);
});

test('a solo extra page is always shown alone; an odd page after it stands alone on its own side', () => {
  const solo = (id, after) => Object.assign(VIDEO(id, after), { solo: true });
  const m = model.create(book(9), TWO.concat([solo('unit-1', 3), solo('unit-2', 6)]));
  assert.deepEqual(m.viewFor(2, true), [2, 3]);
  assert.deepEqual(m.viewFor('unit-1', true), ['unit-1']);            // before an even page
  assert.deepEqual(m.viewFor(4, true), [4, 5]);
  assert.deepEqual(m.viewFor(6, true), [6]);
  assert.deepEqual(m.viewFor('unit-2', true), ['unit-2']);            // before an odd page
  assert.deepEqual(m.viewFor(7, true), [7]);
  assert.deepEqual(m.viewFor(8, true), [8, 9]);
  assert.equal(m.after([6]), 'unit-2');
  assert.equal(m.after(['unit-2']), 7);
  assert.equal(m.before([7]), 'unit-2');
  assert.equal(m.after([7]), 8);
});
