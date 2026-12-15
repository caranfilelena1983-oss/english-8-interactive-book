// Pure icon layout of the page hotspots (no DOM needed).
// Run: node --test site/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { layout, layoutPage, kinds, shows } = require('../js/reader/hotspots.js');
const path = require('node:path');

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} != ${b}`);

// Capsule spec: one compact pill per hotspot, attached just left of the
// exercise number. Visual thickness T = 3.2 % of the page width, at least 14 px (so the layout is
// the same, in % of the page, on a laptop spread and on a classroom board); on touch (coarse) every
// segment is >= 24 px along the capsule and gets an invisible hit extension to 24 px across it.
// Icons must not "slide" — a vertical capsule hangs from its number:
// the FIRST icon is level with the number line on every page and every screen.

test('one icon: a T x T capsule, T = 3.2 % of the page width, right edge 0.7 % left of x, centred on y', () => {
  const L = layout({ x: 0.2, y: 0.5 }, 1, 600, 780);
  near(L.width, 100 * 19.2 / 600, 'width');
  near(L.height, 100 * 19.2 / 780, 'height');
  near(L.left + L.width, 20 - 0.7, 'right edge');
  near(L.top + L.height / 2, 50, 'v-centre');
  assert.equal(L.stacked, false);
  near(L.nub, 50, 'connector points at the number line');
});

test('two icons form one horizontal capsule when they fit left of x (no gap between segments)', () => {
  const L = layout({ x: 0.3, y: 0.4 }, 2, 600, 780);
  assert.equal(L.stacked, false);
  near(L.left + L.width, 29.3, 'right edge');
  near(L.width, 100 * 2 * 19.2 / 600, 'capsule length = 2 segments');
  near(L.size, 50, 'each segment is half the capsule');
});

test('the capsule never gets thinner than 14 px on a small page', () => {
  const L = layout({ x: 0.3, y: 0.5 }, 1, 300, 390);
  near(L.width, 100 * 14 / 300, 'width');
});

test('same layout (in % of the page) on a laptop spread and on a board, from 440 px pages up', () => {
  [[{ x: 0.075, y: 0.317 }, 3], [{ x: 0.3, y: 0.4 }, 2], [{ x: 0.2, y: 0.5 }, 1]].forEach(([h, n]) => {
    const a = layout(h, n, 476, 476 * 1.3), b = layout(h, n, 1547, 1547 * 1.3);
    ['left', 'top', 'width', 'height', 'size', 'nub'].forEach((k) => near(a[k], b[k], k));
    assert.equal(a.stacked, b.stacked);
  });
});

test('touch: segments are >= 24 px along the capsule and the hit area is >= 24 px across it', () => {
  const L = layout({ x: 0.3, y: 0.5 }, 2, 363, 472, { coarse: true });
  assert.equal(L.stacked, false);
  near(L.width, 100 * 48 / 363, 'two 24 px segments');
  near(L.height, 100 * 14 / 472, 'visual thickness stays 14 px');
  near(L.pad, 100 * 5 / 14, 'invisible extension: 5 px each side');
  const V = layout({ x: 0.075, y: 0.5 }, 2, 363, 472, { coarse: true });
  assert.equal(V.stacked, true, 'no room for 48 px in a 27 px margin');
  near(V.height, 100 * 48 / 472, 'vertical capsule of two 24 px segments');
});

test('icons that do not fit in the margin become one vertical capsule hanging from the number', () => {
  const L = layout({ x: 0.075, y: 0.317 }, 3, 577, 750);
  assert.equal(L.stacked, true);
  assert.ok(L.left + L.width <= 7.5 - 0.7 + 1e-9, 'right edge left of the number');
  assert.ok(L.left >= 0.1, 'inside the page');
  const T = 0.032 * 577;
  near((L.top / 100) * 750 + T / 2, 0.317 * 750, 'first icon centred on the number line');
  near(L.nub, 100 / 6, 'connector points at the first icon');
  near(L.size, 100 / 3, 'three equal segments');
});

test('group is kept inside the page vertically', () => {
  const L = layout({ x: 0.3, y: 0 }, 1, 600, 780);
  near(L.top, 0, 'top clamp');
  const B = layout({ x: 0.3, y: 1 }, 1, 600, 780);
  near(B.top + B.height, 100, 'bottom clamp');
});

test('a hotspot may set its own thickness (fraction of page width), floor 10 px (fine pointer only)', () => {
  const L = layout({ x: 0.967, y: 0.15, size: 0.03 }, 1, 600, 780);
  near(L.width, 3, 'width = size');
  near(L.left + L.width, 96.7 - 0.7, 'right edge');
  const S = layout({ x: 0.967, y: 0.15, size: 0.03 }, 1, 300, 390);
  near(S.width, 100 * 10 / 300, 'floor 10 px');
  const D = layout({ x: 0.967, y: 0.15, size: 0 }, 1, 600, 780);
  near(D.width, 100 * 19.2 / 600, 'size 0 => default');
});

/* ---------------- which icons a hotspot shows ---------------- */

test('kinds: the activity icon only for an existing interactive activity; key and audio stay', () => {
  const h = { icons: ['audio', 'activity', 'answers'], activity: 'a', audio: 's' };
  assert.deepEqual(kinds(h, { id: 'a' }), ['audio', 'activity', 'answers']);
  assert.deepEqual(kinds(h, { id: 'a', interactive: false }), ['audio', 'answers']);
  assert.deepEqual(kinds(h, null), ['audio', 'answers']);
  assert.deepEqual(kinds({ icons: ['audio', 'answers'], activity: 'a' }, { id: 'a' }), ['answers'], 'audio needs an id');
  assert.deepEqual(kinds({ icons: ['audio'], choices: [{ label: 'w', options: [] }] }, null), ['audio'], 'a chooser counts as audio');
  assert.deepEqual(kinds({ icons: ['bogus', 'answers'] }, null), ['answers']);
});

/* ---------------- whole-page layout: collisions and section tabs ---------------- */

// Collisions are checked on the hit area (= the visual capsule on a fine pointer).
const px = (L, W, H) => { const r = L.hit; return { l: r.left * W / 100, t: r.top * H / 100, r: (r.left + r.width) * W / 100, b: (r.top + r.height) * H / 100 }; };
const hit = (a, b) => a.l < b.r - 1e-6 && b.l < a.r - 1e-6 && a.t < b.b - 1e-6 && b.t < a.b - 1e-6;

function assertClean(out, W, H, label) {
  const boxes = out.map((L) => px(L, W, H));
  boxes.forEach((a, i) => {
    assert.ok(a.l >= -1e-6 && a.t >= -1e-6 && a.r <= W + 1e-6 && a.b <= H + 1e-6, `${label}: group ${i} leaves the page`);
    boxes.forEach((b, j) => { if (j > i) assert.ok(!hit(a, b), `${label}: groups ${i} and ${j} overlap`); });
  });
}

test('layoutPage: groups that would overlap are pushed apart and stay on the page', () => {
  const W = 577, H = 750;
  const items = [{ h: { x: 0.075, y: 0.40 }, n: 3 }, { h: { x: 0.075, y: 0.42 }, n: 1 }, { h: { x: 0.075, y: 0.99 }, n: 2 }, { h: { x: 0.075, y: 1 }, n: 1 }];
  const out = layoutPage(items, W, H, [], {});
  assert.equal(out.length, 4);
  assertClean(out, W, H, 'synthetic');
  // the first group keeps its own place (sorted by y, nothing above it)
  const solo = layout(items[0].h, 3, W, H);
  near(out[0].top, solo.top, 'first group unchanged');
});

test('layoutPage: a group moves just below a printed section tab when it stays beside its number', () => {
  const W = 577, H = 750;
  const tab = [0, 0.446, 0.16, 0.478];           // "Reading" on p. 6
  const items = [{ h: { x: 0.075, y: 0.485 }, n: 2 }];
  const [L] = layoutPage(items, W, H, [tab], {});
  const b = px(L, W, H);
  assert.ok(b.t >= tab[3] * H - 1e-6, 'below the tab');
  assert.ok(b.t <= 0.485 * H + 1e-6, 'still level with the exercise number');
});

test('layoutPage: the tab is only a preference — a group never jumps away from its number', () => {
  const W = 363, H = 472;
  const tab = [0, 0.40, 0.16, 0.48];             // a tall tab right on the number
  const [L] = layoutPage([{ h: { x: 0.075, y: 0.42 }, n: 1 }], W, H, [tab], { coarse: true });
  const b = px(L, W, H);
  assert.ok(b.t <= 0.42 * H && b.b >= 0.42 * H, 'covers the tab rather than leaving the number');
});

test('shows: pointer-specific hotspots (per-word icons on a mouse, one chooser on touch)', () => {
  assert.equal(shows({}, true), true);
  assert.equal(shows({ pointer: 'fine' }, false), true);
  assert.equal(shows({ pointer: 'fine' }, true), false);
  assert.equal(shows({ pointer: 'coarse' }, true), true);
  assert.equal(shows({ pointer: 'coarse' }, false), false);
});

test('real pp. 6–8 hotspots: no two capsules (hit areas) overlap, none covers a section tab on desktop, touch targets >= 24 px', () => {
  global.window = global;
  require(path.join(__dirname, '..', 'data', 'book.js'));
  const B = global.BOOK;
  const acts = {};
  Object.values(B.lessons).forEach((l) => (l.activities || []).forEach((a) => { acts[a.id] = a; }));
  const cases = [[577, 750, false], [363, 472, false], [363, 472, true], [604, 785, true], [577, 750, true]];
  for (const [W, H, coarse] of cases) {
    for (const page of [6, 7, 8]) {
      const items = B.hotspots.filter((h) => h.page === page && shows(h, coarse))
        .map((h) => ({ h, n: kinds(h, acts[h.activity] || null).length }))
        .filter((it) => it.n > 0);
      assert.ok(items.length > 0, `p. ${page} has hotspots`);
      const tabs = (B.tabs || {})[page] || [];
      const out = layoutPage(items, W, H, tabs, { coarse });
      const label = `p. ${page} at ${W}x${H}${coarse ? ' touch' : ''}`;
      assertClean(out, W, H, label);
      out.forEach((L, i) => {
        const along = L.size / 100 * (L.stacked ? L.height * H : L.width * W) / 100;
        const across = L.stacked ? L.hit.width * W / 100 : L.hit.height * H / 100;
        if (coarse) {
          assert.ok(along >= 24 - 1e-6 && across >= 24 - 1e-6, `${label}: group ${i} target ${along}x${across} < 24 px`);
        }
        if (W === 577 && !coarse) {
          const b = px(L, W, H);
          tabs.forEach((t) => assert.ok(!hit(b, { l: t[0] * W, t: t[1] * H, r: t[2] * W, b: t[3] * H }), `${label}: group ${i} covers a tab`));
        }
      });
    }
  }
});
