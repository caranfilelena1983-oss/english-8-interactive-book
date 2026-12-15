/* Pure helpers of the sign-in page (no DOM): word-of-the-day choice and info-card placement.
   Loaded by the browser as an ES module and imported by the node tests (library/tests/). */

const DAY_MS = 86400000;

/** Calendar-day number of a Date in the viewer's own time zone (same all day, +1 each midnight, DST-safe). */
export function dayNumber(date) {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
}

/** Index of the word of the day: one word per calendar day, cycling through all `count` words;
    `step` moves to the next/previous word ("Another word"). */
export function wordIndexForDate(date, count, step = 0) {
  if (!(count > 0)) return 0;
  const n = dayNumber(date) + step;
  return ((n % count) + count) % count;
}

/** A random word index for this visit, never the word shown on the previous visit (when there
    are 2+ words). `rand` is Math.random-like; `previous` may be missing or out of range. */
export function randomWordIndex(count, previous, rand = Math.random) {
  if (!(count > 0)) return 0;
  const prev = Number.isInteger(previous) && previous >= 0 && previous < count ? previous : -1;
  if (count === 1 || prev < 0) return Math.min(count - 1, Math.floor(rand() * count));
  const i = Math.min(count - 2, Math.floor(rand() * (count - 1)));   // one of the other count-1 words
  return i >= prev ? i + 1 : i;
}

/** Index `start` moved by `step` ("Another word"), cycling through all `count` words. */
export function stepIndex(start, count, step = 0) {
  if (!(count > 0)) return 0;
  const n = start + step;
  return ((n % count) + count) % count;
}

/** true when two rectangles {left, top, right, bottom} overlap (touching edges do not count). */
export function overlaps(a, b) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

/**
 * Where to put a small info card of size {width, height} next to an anchor rectangle.
 * Candidate spots, in order: above it, to the right, to the left (vertically centred), then to the
 * right / left sitting on the bottom of the bounds, then below. Spots above and below are first slid
 * sideways to fit the bounds. The first spot inside `bounds` that covers neither an `avoid` rectangle
 * (the sign-in form) nor a `soft` one (side panels) wins; else the first that only covers soft ones;
 * else the one covering the least of the avoided area. Returns {left, top, side}.
 */
export function placeCard(anchor, size, { bounds, avoid = [], soft = [], gap = 12 } = {}) {
  const w = size.width, h = size.height;
  const cx = (anchor.left + anchor.right) / 2, cy = (anchor.top + anchor.bottom) / 2;
  const fitX = (x) => clamp(x, bounds.left, bounds.right - w);
  const fitY = (y) => clamp(y, bounds.top, bounds.bottom - h);
  const spots = [
    { side: 'above', left: fitX(cx - w / 2), top: anchor.top - gap - h },
    { side: 'right', left: anchor.right + gap, top: fitY(cy - h / 2) },
    { side: 'left', left: anchor.left - gap - w, top: fitY(cy - h / 2) },
    { side: 'right', left: anchor.right + gap, top: bounds.bottom - h },
    { side: 'left', left: anchor.left - gap - w, top: bounds.bottom - h },
    { side: 'below', left: fitX(cx - w / 2), top: anchor.bottom + gap },
  ];
  const box = (s) => ({ left: s.left, top: s.top, right: s.left + w, bottom: s.top + h });
  const inside = (r) => r.left >= bounds.left - 0.5 && r.right <= bounds.right + 0.5
    && r.top >= bounds.top - 0.5 && r.bottom <= bounds.bottom + 0.5;
  const covered = (r, list) => list.reduce((sum, a) => sum + (overlaps(r, a)
    ? (Math.min(r.right, a.right) - Math.max(r.left, a.left)) * (Math.min(r.bottom, a.bottom) - Math.max(r.top, a.top))
    : 0), 0);
  const pick = (s) => ({ left: s.left, top: s.top, side: s.side });

  for (const s of spots) {
    const r = box(s);
    if (inside(r) && covered(r, avoid) === 0 && covered(r, soft) === 0) return pick(s);
  }
  for (const s of spots) {
    const r = box(s);
    if (inside(r) && covered(r, avoid) === 0) return pick(s);
  }
  // nothing free: keep each spot inside the bounds and take the one hiding the least of the form
  let best = null;
  for (const s of spots) {
    const fixed = { side: s.side, left: fitX(s.left), top: fitY(s.top) };
    const c = covered(box(fixed), avoid);
    if (!best || c < best.c) best = { c, spot: fixed };
  }
  return best.spot;
}
