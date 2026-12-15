'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const cover = require('../js/reader/cover.js');

const RECTS = [[0.1, 0.5, 0.2, 0.6], [0.6, 0.7, 0.9, 0.8]];

function inside(p, rects) {
  return rects.some((r) => p.x >= r[0] && p.x <= r[2] && p.y >= r[1] && p.y <= r[3]);
}

test('twinkleSchedule is deterministic: same seed -> same points', () => {
  assert.deepEqual(cover.twinkleSchedule(7, 20, RECTS), cover.twinkleSchedule(7, 20, RECTS));
});

test('twinkleSchedule: different seeds give different points', () => {
  assert.notDeepEqual(cover.twinkleSchedule(1, 10, RECTS), cover.twinkleSchedule(2, 10, RECTS));
});

test('twinkleSchedule returns n points {x, y, period, phase}, all inside the given rects', () => {
  const pts = cover.twinkleSchedule(42, 40, RECTS);
  assert.equal(pts.length, 40);
  for (const p of pts) {
    assert.deepEqual(Object.keys(p).sort(), ['period', 'phase', 'x', 'y']);
    assert.ok(inside(p, RECTS), `point ${p.x},${p.y} outside the rects`);
    assert.ok(p.period >= 1.5 && p.period <= 6, `period ${p.period} out of range`);
    assert.ok(p.phase >= 0 && p.phase < 1, `phase ${p.phase} out of range`);
  }
});

test('twinkleSchedule spreads points over the rects by area (the larger rect gets more)', () => {
  const pts = cover.twinkleSchedule(3, 300, RECTS);
  const small = pts.filter((p) => inside(p, [RECTS[0]])).length;
  assert.ok(small > 30 && small < 120, `small rect got ${small} of 300`);
});

test('twinkleSchedule defaults to the cover buildings, all inside the photo (below the title band)', () => {
  const pts = cover.twinkleSchedule(9, 40);
  assert.equal(pts.length, 40);
  assert.ok(pts.every((p) => inside(p, cover.BUILDINGS)));
  assert.ok(pts.every((p) => p.y > 0.46 && p.y < 0.85), 'points must stay on the skyline');
});

test('twinkleSchedule handles n = 0 and empty rects', () => {
  assert.deepEqual(cover.twinkleSchedule(1, 0, RECTS), []);
  assert.deepEqual(cover.twinkleSchedule(1, 5, []), []);
});

test('isCoverVisible: true only when printed page 0 is in the view', () => {
  assert.equal(cover.isCoverVisible([0]), true);
  assert.equal(cover.isCoverVisible([6, 7]), false);
  assert.equal(cover.isCoverVisible([1]), false);
  assert.equal(cover.isCoverVisible([]), false);
  assert.equal(cover.isCoverVisible(null), false);
});

test('layer positions are normalized and the aviation light sits on the antenna tip', () => {
  const s = cover.SPOTS;
  for (const k of ['beacon', 'sun']) {
    assert.ok(s[k].x > 0 && s[k].x < 1 && s[k].y > 0 && s[k].y < 1, k);
  }
  assert.ok(Math.abs(s.beacon.x - 0.576) < 0.01 && Math.abs(s.beacon.y - 0.21) < 0.01);
  assert.ok(s.river[1] > 0.85 && s.river[3] <= 1);
});

/* ---------------- living cover v2: bridge traffic, river, Union Jack ---------------- */

function nearX(x) {          // deck point whose x is closest to x (bisection on the arc parameter)
  let lo = 0, hi = cover.DECK_LEN;
  for (let k = 0; k < 40; k++) {
    const m = (lo + hi) / 2;
    if (cover.deckPoint(m).x < x) lo = m; else hi = m;
  }
  return cover.deckPoint(lo);
}

test('deckPoint follows the measured bridge roadway: x grows, y falls toward Manhattan', () => {
  const L = cover.DECK_LEN;
  assert.ok(L > 40 && L < 140, `deck length ${L} car lengths`);
  const a = cover.deckPoint(0), b = cover.deckPoint(L);
  assert.ok(a.x < 0, 'path starts off the left edge');
  assert.ok(b.x > 1, 'path ends off the right edge');
  let prev = a;
  for (let i = 1; i <= 50; i++) {
    const p = cover.deckPoint(L * i / 50);
    assert.ok(p.x > prev.x, 'x increases along the deck');
    assert.ok(p.y >= prev.y - 1e-9, 'deck descends to the right');
    assert.ok(p.len > 0 && p.ht > 0 && p.ht < p.len);
    prev = p;
  }
  // measured floor line on p000.jpg (1575x2048): (200,1414) Brooklyn span, (1100,1590) main span
  assert.ok(Math.abs(nearX(200 / 1575).y * 2048 - 1414) < 3);
  assert.ok(Math.abs(nearX(1100 / 1575).y * 2048 - 1590) < 3);
  assert.ok(nearX(1100 / 1575).len < nearX(200 / 1575).len * 0.6, 'perspective: far cars are smaller');
});

test('deckPoint clamps outside [0, DECK_LEN] and gives the slope angle', () => {
  const L = cover.DECK_LEN;
  assert.deepEqual(cover.deckPoint(-5), cover.deckPoint(0));
  assert.deepEqual(cover.deckPoint(L + 5), cover.deckPoint(L));
  const p = cover.deckPoint(L * 0.1);
  assert.ok(p.angle > 0.05 && p.angle < 0.4, `angle ${p.angle}`);
});

test('the tower pier hides the deck between the two spans', () => {
  const [x0, x1] = cover.PIER;
  assert.ok(x0 > 0.49 && x0 < 0.52 && x1 > 0.54 && x1 < 0.57);
});

test('carSchedule is deterministic and returns n cars in both directions', () => {
  assert.deepEqual(cover.carSchedule(5, 10), cover.carSchedule(5, 10));
  assert.notDeepEqual(cover.carSchedule(5, 10), cover.carSchedule(6, 10));
  const cars = cover.carSchedule(5, 10);
  assert.equal(cars.length, 10);
  assert.ok(cars.some((c) => c.dir === 1) && cars.some((c) => c.dir === -1));
  for (const c of cars) {
    assert.ok(c.speed >= 1.2 && c.speed <= 3, `speed ${c.speed}`);
    assert.ok(c.cycle > cover.DECK_LEN, 'every car spends some time off the bridge');
    assert.ok(c.offset >= 0 && c.offset < c.cycle);
    assert.match(c.color, /^#[0-9a-f]{6}$/i);
    assert.ok(['sedan', 'hatch', 'suv', 'van', 'taxi'].includes(c.kind), c.kind);
  }
  assert.deepEqual(cover.carSchedule(1, 0), []);
});

test('carSchedule: cars sharing a lane never touch (spacing >= 3 car lengths at any time)', () => {
  const cars = cover.carSchedule(11, 12);
  for (const t of [0, 3.3, 17, 61.5, 200, 1234.5]) {
    for (const dir of [1, -1]) {
      const lane = cars.filter((c) => c.dir === dir);
      const us = lane.map((c) => (c.offset + c.speed * t) % c.cycle).sort((a, b) => a - b);
      const cyc = lane[0].cycle;
      for (let i = 0; i < us.length; i++) {
        const gap = i ? us[i] - us[i - 1] : us[0] + cyc - us[us.length - 1];
        assert.ok(gap >= 3 - 1e-9, `gap ${gap} at t=${t}`);
      }
    }
  }
});

test('carAt: position along the deck, -1 while the car is off the bridge, direction respected', () => {
  const L = cover.DECK_LEN;
  const fwd = { dir: 1, speed: 2, cycle: L + 20, offset: 0, span: L };
  assert.equal(cover.carAt(fwd, 0), 0);
  assert.equal(cover.carAt(fwd, 5), 10);
  assert.equal(cover.carAt(fwd, (L + 10) / 2), -1);
  const back = Object.assign({}, fwd, { dir: -1 });
  assert.equal(cover.carAt(back, 5), L - 10);
  assert.ok(cover.carAt(fwd, 7) > cover.carAt(fwd, 6));
});

function inPoly(pts, x, y) {
  let ins = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
function ujColor(paths, x, y) {
  let c = null;
  for (const p of paths) if (inPoly(p.pts, x, y)) c = p.fill;
  return c;
}
const UJ_B = '#012169', UJ_R = '#C8102E', UJ_W = '#FFFFFF';

test('unionJackPaths: blue field, white & red saltires, white & red cross, in painting order', () => {
  const P = cover.unionJackPaths(60, 30);
  assert.equal(P[0].fill, UJ_B);
  assert.deepEqual([...new Set(P.map((p) => p.fill))].sort(), [UJ_B, UJ_R, UJ_W].sort());
  assert.equal(P[P.length - 1].fill, UJ_R, 'the red cross is painted last');
  // cross: red 6 units wide (h/5), white border out to 10 units (h/3)
  assert.equal(ujColor(P, 30, 15), UJ_R);
  assert.equal(ujColor(P, 32.9, 2), UJ_R);
  assert.equal(ujColor(P, 34, 2), UJ_W);
  assert.equal(ujColor(P, 36, 2), UJ_B);
  assert.equal(ujColor(P, 10, 17.9), UJ_R);
  assert.equal(ujColor(P, 10, 19), UJ_W);
  assert.equal(ujColor(P, 10, 21), UJ_B);
});

test('unionJackPaths: the red saltire is counterchanged (broad white above the red at the hoist)', () => {
  const P = cover.unionJackPaths(60, 30);
  const s5 = Math.sqrt(5);
  // upper hoist quadrant: diagonal (0,0)->(30,15); (1,-2)/sqrt5 points to its upper side
  const at = (k) => ujColor(P, 10 + k / s5, 5 - 2 * k / s5);
  assert.equal(at(-1), UJ_R, 'red just below the diagonal');
  assert.equal(at(1), UJ_W, 'broad white above');
  assert.equal(at(-2.5), UJ_W, 'narrow white border below the red');
  assert.equal(at(4), UJ_B);
  assert.equal(at(-4), UJ_B);
  // 180-degree rotational symmetry, but not mirror symmetry
  for (const [x, y] of [[8, 4.5], [12, 6.6], [50, 3.6], [47, 24], [5.4, 27.9], [9.3, 5.4]]) {
    assert.equal(ujColor(P, x, y), ujColor(P, 60 - x, 30 - y), `rot at ${x},${y}`);
  }
  assert.notEqual(ujColor(P, 10 - 1 / s5, 5 + 2 / s5), ujColor(P, 50 + 1 / s5, 5 + 2 / s5));
});

test('unionJackPaths scales with the flag height for other aspect ratios', () => {
  const P = cover.unionJackPaths(130, 60);   // unit = h / 30 = 2
  assert.equal(ujColor(P, 65 + 5.9, 1), UJ_R);
  assert.equal(ujColor(P, 65 + 9.5, 1), UJ_W);
  assert.equal(ujColor(P, 65 + 10.5, 1), UJ_B);
});

test('waterShift: calm at the waterline, rippling more toward the viewer, |dx| <= a', () => {
  const top = cover.SPOTS.river[1];
  const s0 = cover.waterShift(top, 3), s1 = cover.waterShift(0.99, 3);
  assert.ok(s0.a < 0.8 && s1.a > 3 && s1.a < 8, `${s0.a} ${s1.a}`);
  for (let y = top; y <= 1; y += 0.007) {
    for (const t of [0, 1.7, 9.2]) {
      const s = cover.waterShift(y, t);
      assert.ok(Math.abs(s.dx) <= s.a + 1e-9 && Math.abs(s.dy) <= 2.5);
    }
  }
  assert.notDeepEqual(cover.waterShift(0.95, 1), cover.waterShift(0.95, 1.5), 'water moves');
  assert.deepEqual(cover.waterShift(0.95, 1), cover.waterShift(0.95, 1));
});

test('titlePhase: a Union Jack wave and a white sheen take turns on the title, never together', () => {
  let flags = 0, sheens = 0;
  for (let t = 0; t < 40000; t += 50) {
    const p = cover.titlePhase(t);
    assert.ok(!(p.flag !== null && p.sheen !== null), `overlap at ${t}`);
    if (p.flag !== null) { flags++; assert.ok(p.flag >= 0 && p.flag < 1); }
    if (p.sheen !== null) { sheens++; assert.ok(p.sheen >= 0 && p.sheen < 1); }
  }
  assert.ok(flags > 0 && sheens > 0);
  assert.equal(cover.titlePhase(0).flag, null, 'the first wave waits for the entrance fade');
  const starts = [];
  for (let t = 0, was = false; t < 40000; t += 10) {
    const on = cover.titlePhase(t).flag !== null;
    if (on && !was) starts.push(t);
    was = on;
  }
  assert.ok(starts.length >= 3);
  for (let i = 1; i < starts.length; i++) {
    const d = starts[i] - starts[i - 1];
    assert.ok(d >= 8000 && d <= 10000, `period ${d}`);
  }
});

test('boatAt: an occasional small boat on the river, below the publisher logo', () => {
  let seen = 0, hidden = 0;
  for (let t = 0; t < 200; t += 0.5) {
    const b = cover.boatAt(t);
    if (!b) { hidden++; continue; }
    seen++;
    assert.ok(b.y > cover.SPOTS.logo[3] && b.y < 0.99, `y ${b.y}`);
    assert.ok(b.x > -0.1 && b.x < 1.1);
    assert.ok(b.len > 0.02 && b.len < 0.07);
  }
  assert.ok(seen > 0 && hidden > seen, `boat on screen ${seen} of ${seen + hidden}`);
});
