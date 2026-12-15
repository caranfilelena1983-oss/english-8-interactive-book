// Pure helpers of the glossary popovers (no DOM needed).
// Run: node --test site/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { placePopover, tint, wordLabel, safeColor } = require('../js/reader/glossary.js');

const word = (left, top, w = 40, h = 14) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h });

test('popover sits below the word, centred on it', () => {
  const P = placePopover(word(500, 200), 280, 160, 1440, 900);
  assert.equal(P.side, 'below');
  assert.ok(P.top >= 214 && P.top <= 214 + 12, `top ${P.top} just under the word`);
  assert.equal(P.left, 520 - 140);
});

test('flips above the word near the bottom of the viewport', () => {
  const P = placePopover(word(500, 820), 280, 160, 1440, 900);
  assert.equal(P.side, 'above');
  assert.ok(P.top + 160 <= 820, 'bottom edge above the word');
  assert.ok(P.top >= 0);
});

test('clamps horizontally at both edges', () => {
  const L = placePopover(word(2, 200), 280, 160, 375, 700);
  assert.ok(L.left >= 8, `left ${L.left}`);
  const R = placePopover(word(350, 200, 20), 280, 160, 375, 700);
  assert.ok(R.left + 280 <= 375 - 8, `right edge ${R.left + 280}`);
});

test('a popover wider than the viewport starts at the margin', () => {
  const P = placePopover(word(100, 100), 400, 160, 375, 700);
  assert.equal(P.left, 8);
});

test('no room above or below: stays inside the viewport on the roomier side', () => {
  const P = placePopover(word(100, 150), 280, 260, 375, 400);
  assert.ok(P.top >= 8 && P.top + 260 <= 400 - 8 + 1e-9, `top ${P.top}`);
  const Q = placePopover(word(100, 380), 280, 300, 375, 400);
  assert.ok(Q.top >= 8, `top ${Q.top}`);
});

test('word partly off-screen still yields an on-screen popover', () => {
  const P = placePopover(word(-30, -10), 280, 160, 1440, 900);
  assert.ok(P.left >= 8 && P.top >= 8);
});

test('tint turns a hex colour into a translucent rgba', () => {
  assert.equal(tint('#814997', 0.15), 'rgba(129,73,151,0.15)');
  assert.equal(tint('bad', 0.15), null);
});

test('safeColor accepts only #rrggbb', () => {
  assert.equal(safeColor('#814997'), '#814997');
  assert.equal(safeColor('red;background:url(x)'), null);
  assert.equal(safeColor(undefined), null);
});

test('wordLabel for screen readers', () => {
  assert.equal(wordLabel({ text: 'instil' }), 'instil: show translation');
  assert.equal(wordLabel({ text: 'gross', hideMeaning: true }), 'gross: show pronunciation');
});

test('showsMeaning: false only for hideMeaning entries', () => {
  const { showsMeaning } = require('../js/reader/glossary.js');
  assert.equal(showsMeaning({ text: 'instil', ru: 'внушать', en: 'x' }), true);
  assert.equal(showsMeaning({ text: 'gross', hideMeaning: true }), false);
  assert.equal(showsMeaning(null), false);
});
