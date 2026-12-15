// Pure helpers of the sign-in page: word of the day by date and info-card placement.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { dayNumber, wordIndexForDate, randomWordIndex, stepIndex, overlaps, placeCard } from '../public/assets/lib.js';
import { WORDS } from '../public/assets/words.js';

test('dayNumber is the same all day and +1 at local midnight', () => {
  const morning = new Date(2030, 10, 29, 0, 0, 1);
  const night = new Date(2030, 10, 29, 23, 59, 59);
  const next = new Date(2030, 10, 30, 0, 0, 0);
  assert.equal(dayNumber(morning), dayNumber(night));
  assert.equal(dayNumber(next), dayNumber(morning) + 1);
  // across a month and a year boundary, and over a DST change (last Sunday of March / October)
  assert.equal(dayNumber(new Date(2031, 0, 1)) - dayNumber(new Date(2030, 11, 31)), 1);
  assert.equal(dayNumber(new Date(2031, 2, 29, 12)) - dayNumber(new Date(2031, 2, 27, 12)), 2);
  assert.equal(dayNumber(new Date(2030, 9, 26, 1)) - dayNumber(new Date(2030, 9, 24, 23)), 2);
});

test('word of the day: stable within a day, next word the next day, all words in one cycle', () => {
  const n = WORDS.length;
  const d0 = new Date(2030, 10, 29, 8);
  assert.equal(wordIndexForDate(d0, n), wordIndexForDate(new Date(2030, 10, 29, 22), n));
  assert.equal(wordIndexForDate(new Date(2030, 10, 30, 8), n), (wordIndexForDate(d0, n) + 1) % n);
  const seen = new Set();
  for (let i = 0; i < n; i++) seen.add(wordIndexForDate(new Date(2030, 10, 29 + i), n));
  assert.equal(seen.size, n);
  // "Another word" steps forwards and backwards and always stays in range
  assert.equal(wordIndexForDate(d0, n, 1), (wordIndexForDate(d0, n) + 1) % n);
  for (const step of [-1000, -1, 0, 1, 7, 999]) {
    const i = wordIndexForDate(d0, n, step);
    assert.ok(Number.isInteger(i) && i >= 0 && i < n, `step ${step} -> ${i}`);
  }
  assert.equal(wordIndexForDate(d0, 0), 0);
  assert.equal(wordIndexForDate(new Date(1950, 0, 1), n) >= 0, true);
});

test('random word on each visit: any word can come up, never the previous one, always in range', () => {
  const n = WORDS.length;
  const seen = new Set();
  for (let k = 0; k < n; k++) seen.add(randomWordIndex(n, undefined, () => k / n));
  assert.equal(seen.size, n);
  for (let prev = 0; prev < n; prev++) {
    const got = new Set();
    for (const r of [0, 0.25, 0.5, 0.75, 0.999999, 1]) {
      const i = randomWordIndex(n, prev, () => r);
      assert.ok(Number.isInteger(i) && i >= 0 && i < n && i !== prev, `prev ${prev} r ${r} -> ${i}`);
      got.add(i);
    }
    assert.ok(got.size > 1);
  }
  for (let k = 0; k < n - 1; k++) assert.notEqual(randomWordIndex(n, 3, () => k / (n - 1)), 3);
  assert.equal(randomWordIndex(n, NaN, () => 0.5), Math.floor(0.5 * n));
  assert.equal(randomWordIndex(n, 99, () => 0), 0);
  assert.equal(randomWordIndex(1, 0, () => 0.7), 0);
  assert.equal(randomWordIndex(0, 0), 0);
  // "Another word" steps on from the random start and stays in range
  assert.equal(stepIndex(n - 1, n, 1), 0);
  assert.equal(stepIndex(0, n, -1), n - 1);
  for (const step of [-1000, 7, 999]) { const i = stepIndex(5, n, step); assert.ok(i >= 0 && i < n); }
});

test('word list: ~20 complete entries from the book, each example uses its word', () => {
  assert.ok(WORDS.length >= 18 && WORDS.length <= 24, `count ${WORDS.length}`);
  const names = new Set();
  for (const e of WORDS) {
    for (const k of ['w', 'ipa', 'pos', 'ru', 'ro', 'ex']) assert.ok(typeof e[k] === 'string' && e[k].trim(), `${e.w}.${k}`);
    assert.match(e.ipa, /^\/[^/]+\/$/, `${e.w} IPA in slashes`);
    assert.match(e.ru, /[а-яё]/i, `${e.w} RU is Cyrillic`);
    assert.doesNotMatch(e.ro, /[а-яё]/i, `${e.w} RO is Latin`);
    assert.doesNotMatch(e.ro, /[şţŞŢ]/, `${e.w} RO uses comma-below ș ț`);
    assert.ok(e.ex.toLowerCase().includes(e.w.toLowerCase()), `${e.w} appears in its example`);
    assert.ok(Number.isInteger(e.unit) && e.unit >= 1 && e.unit <= 6, `${e.w} unit`);
    assert.ok(!names.has(e.w), `${e.w} duplicated`);
    names.add(e.w);
  }
});

test('overlaps: shared area only, touching edges do not count', () => {
  const a = { left: 0, top: 0, right: 10, bottom: 10 };
  assert.equal(overlaps(a, { left: 5, top: 5, right: 15, bottom: 15 }), true);
  assert.equal(overlaps(a, { left: 10, top: 0, right: 20, bottom: 10 }), false);
  assert.equal(overlaps(a, { left: 0, top: 11, right: 10, bottom: 20 }), false);
});

test('placeCard: above the landmark when free, never over the form, always inside the screen', () => {
  const bounds = { left: 16, top: 0, right: 1424, bottom: 900 };
  const form = { left: 494, top: 86, right: 946, bottom: 672 };
  const size = { width: 260, height: 150 };

  // statue (left of the form): plain "above"
  const statue = { left: 300, top: 620, right: 360, bottom: 860 };
  const s = placeCard(statue, size, { bounds, avoid: [form] });
  assert.equal(s.side, 'above');
  assert.equal(s.top, 620 - 12 - 150);

  // bridge tower right under the form: "above" would cover the form -> beside it, not over it
  const tower = { left: 700, top: 680, right: 800, bottom: 860 };
  const t = placeCard(tower, size, { bounds, avoid: [form] });
  assert.notEqual(t.side, 'above');
  const tr = { left: t.left, top: t.top, right: t.left + 260, bottom: t.top + 150 };
  assert.equal(overlaps(tr, form), false);
  assert.ok(tr.left >= bounds.left && tr.right <= bounds.right && tr.top >= bounds.top && tr.bottom <= bounds.bottom);

  // landmark at the right edge: slid left to stay on screen
  const edge = { left: 1400, top: 700, right: 1440, bottom: 860 };
  const e = placeCard(edge, size, { bounds, avoid: [form] });
  assert.ok(e.left + 260 <= bounds.right);

  // side panel above the statue (soft): beside the statue instead of over the panel
  const panel = { left: 120, top: 140, right: 420, bottom: 590 };
  const low = placeCard(statue, size, { bounds, avoid: [form], soft: [panel] });
  const lr = { left: low.left, top: low.top, right: low.left + 260, bottom: low.top + 150 };
  assert.equal(overlaps(lr, form), false);
  assert.equal(overlaps(lr, panel), false);
  assert.notEqual(low.side, 'above');
  // a soft panel is still covered rather than the form when nothing else fits
  const tight = { left: 16, top: 0, right: 760, bottom: 900 };
  const sf = placeCard({ left: 300, top: 700, right: 360, bottom: 880 }, size,
    { bounds: tight, avoid: [{ left: 380, top: 0, right: 760, bottom: 900 }], soft: [{ left: 16, top: 0, right: 370, bottom: 700 }] });
  assert.equal(overlaps({ left: sf.left, top: sf.top, right: sf.left + 260, bottom: sf.top + 150 }, { left: 380, top: 0, right: 760, bottom: 900 }), false);

  // phone: nowhere is free -> the spot that hides the least of the form, still inside the screen
  const phone = { left: 16, top: 0, right: 359, bottom: 812 };
  const phoneForm = { left: 16, top: 0, right: 359, bottom: 640 };
  const p = placeCard({ left: 40, top: 660, right: 120, bottom: 800 }, size, { bounds: phone, avoid: [phoneForm] });
  assert.ok(p.left >= 16 && p.left + 260 <= 359 && p.top >= 0 && p.top + 150 <= 812);
  assert.ok(p.top >= 640 - 150, 'covers as little of the form as possible');
});
