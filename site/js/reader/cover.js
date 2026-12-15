/* EB.cover — the living cover (printed page 0): effects drawn over the cover photo.
 *
 *   aviation light   CSS-blinking red dot on the One World Trade Center antenna tip
 *   birds            4 inline-SVG gulls gliding across the sky band (CSS, 25 s loop)
 *   canvas .eb-cover-fx     the East River really flows: its band of the page image is redrawn in thin
 *                           horizontal strips with time-varying sine offsets (ripples running toward
 *                           the viewer), dark and light wavelets drifting with the left-to-right
 *                           current, slow broad reflections, an occasional small boat;
 *                           traffic on the Brooklyn Bridge roadway (both directions, perspective-scaled,
 *                           behind the truss lattice and the tower's near pier, head/tail lights);
 *                           sun glare (pulsing glow + slowly turning rays), warm window lights
 *   canvas .eb-cover-sheen  the "English" letters, clipped by the title alpha mask (window.COVER, data
 *                           URI from tools/cover_mask.py, 'destination-in' - works from file://):
 *                           every 9 s a waving Union Jack flows through them, then a warm white sheen
 *   entrance fade (1.2 s, first cover view per session); 3D tilt <= 4 deg on a fine hover pointer.
 *
 * One requestAnimationFrame loop: canvases redrawn at <= 30 fps (tilt eases every frame), DPR <= 2,
 * running only while the cover is in the view, the tab is visible and the canvas is attached; nothing
 * is mounted on other pages or under prefers-reduced-motion. The page image is only drawn onto the
 * canvas (never read back), so file:// works. Layer div.eb-cover: z 1, right after the page image
 * (under the credit pill and ink), pointer-events none. Positions are 0-1 of the page, measured on
 * site/pages/p000.jpg (1575x2048).
 *
 *   PURE (Node-testable):
 *   EB.cover.twinkleSchedule(seed, n, rects = BUILDINGS) -> [{x, y, period, phase}]
 *   EB.cover.isCoverVisible(pages) -> bool
 *   EB.cover.deckPoint(u) -> {x, y, len, ht, angle}  roadway point u car lengths from the left end
 *   EB.cover.carSchedule(seed, n) -> [{dir, lane, speed, cycle, offset, span, kind, color, scale}]
 *   EB.cover.carAt(car, seconds) -> u along the deck, or -1 while the car is off the bridge
 *   EB.cover.unionJackPaths(w, h) -> [{fill, pts}]  painting order; caller clips to [0,w]x[0,h]
 *   EB.cover.waterShift(y, seconds) -> {dx, dy, a}  ripple offset (image px) of the river strip at y
 *   EB.cover.titlePhase(ms) -> {flag: 0-1|null, sheen: 0-1|null}
 *   EB.cover.boatAt(seconds) -> {x, y, len, dir} | null
 *   EB.cover.frames  frames drawn so far; EB.cover.running() -> bool; EB.cover.seek(ms) (verification)
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};

  var IMG = { w: 1575, h: 2048 };

  // Lit-window areas [x0, y0, x1, y1] (facades with visible windows).
  var BUILDINGS = [
    [0.0711, 0.5347, 0.1829, 0.6494],   // white office tower left of the sun
    [0.0076, 0.5688, 0.0813, 0.6348],   // striped tower far left
    [0.2952, 0.5566, 0.3479, 0.6689],   // tower under construction (cranes)
    [0.5333, 0.4688, 0.6190, 0.5762],   // One World Trade Center, lower glass
    [0.6063, 0.5542, 0.6489, 0.6787],   // tower with the twin spires
    [0.6857, 0.4688, 0.7937, 0.6885],   // 8 Spruce Street (rippled facade)
    [0.8013, 0.5176, 0.8584, 0.6934],   // Woolworth Building
    [0.6413, 0.6958, 0.8159, 0.7500],   // brick block behind the cables, right (above the roadway)
    [0.0254, 0.7080, 0.0889, 0.8008],   // brick tower under the bridge, left
    [0.0952, 0.7422, 0.2381, 0.8008],   // tan block under the bridge, left
    [0.9524, 0.6812, 0.9980, 0.7813]    // white tower, right edge
  ];
  var SPOTS = {
    beacon: { x: 0.5762, y: 0.2100 },      // antenna tip (in the peach gap between "g" and "l")
    sun: { x: 0.2184, y: 0.5264 },         // sun glare between the left towers
    river: [0, 0.886, 1, 1],               // East River band (quay foot at y ~1810 px)
    logo: [0.44, 0.884, 0.556, 0.928],     // "Editura PRUT" logo - the water around it stays still
    photoTop: 0.462                        // bottom of the white stripe: fx canvas draws below it
  };

  // Brooklyn Bridge roadway, image px of p000.jpg: [x, y, carLength, carHeight]. y is the top of the
  // floor-beam row (where the wheels run); sizes come from the beam spacing and the truss height.
  // The Brooklyn span passes in front of the tower's far pier and disappears behind its near pier
  // (x 795-873, PIER); the main span recedes to the Manhattan approach, past the right edge.
  var DECK_PX = [
    [-90, 1379, 45, 12.5], [10, 1390, 44, 12], [200, 1414, 42, 12], [400, 1448, 40, 11.5],
    [560, 1479, 38, 11], [700, 1506, 37, 10.5], [795, 1524, 35, 10],
    [873, 1550, 22, 9], [960, 1559, 20, 8.5], [1100, 1590, 18, 8], [1180, 1617, 16.5, 7.5],
    [1300, 1645, 14.5, 7], [1390, 1666, 13, 6.5], [1480, 1675, 12, 6], [1575, 1683, 11, 5.5],
    [1660, 1690, 10.5, 5.2]
  ];
  var PIER = [795 / IMG.w, 873 / IMG.w, 1434 / IMG.h, 1640 / IMG.h];   // x0, x1, y0, y1

  var DECK_U = [0];                        // cumulative length in car lengths ("world" units)
  for (var di = 1; di < DECK_PX.length; di++) {
    var pa = DECK_PX[di - 1], pb = DECK_PX[di];
    DECK_U.push(DECK_U[di - 1] + Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) / ((pa[2] + pb[2]) / 2));
  }
  var DECK_LEN = DECK_U[DECK_U.length - 1];

  function prng(seed) {                    // mulberry32
    var a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function twinkleSchedule(seed, n, rects) {
    rects = rects || BUILDINGS;
    var out = [];
    if (!n || !rects.length) return out;
    var rnd = prng(seed), total = 0;
    var cum = rects.map(function (r) { total += (r[2] - r[0]) * (r[3] - r[1]); return total; });
    for (var i = 0; i < n; i++) {
      var pick = rnd() * total, k = 0;
      while (k < cum.length - 1 && pick > cum[k]) k++;
      var r = rects[k];
      out.push({ x: r[0] + rnd() * (r[2] - r[0]), y: r[1] + rnd() * (r[3] - r[1]),
        period: 1.5 + rnd() * 4.5, phase: rnd() });
    }
    return out;
  }

  function isCoverVisible(pages) { return !!pages && pages.indexOf(0) >= 0; }

  /* ---------------- bridge traffic ---------------- */

  function deckPoint(u) {
    u = Math.max(0, Math.min(DECK_LEN, u));
    var i = 1;
    while (i < DECK_U.length - 1 && DECK_U[i] < u) i++;
    var a = DECK_PX[i - 1], b = DECK_PX[i], f = (u - DECK_U[i - 1]) / (DECK_U[i] - DECK_U[i - 1]);
    return {
      x: (a[0] + (b[0] - a[0]) * f) / IMG.w,
      y: (a[1] + (b[1] - a[1]) * f) / IMG.h,
      len: (a[2] + (b[2] - a[2]) * f) / IMG.w,
      ht: (a[3] + (b[3] - a[3]) * f) / IMG.w,
      angle: Math.atan2(b[1] - a[1], b[0] - a[0])
    };
  }

  var CAR_COLORS = ['#2f3338', '#9ea4aa', '#e4e1da', '#27344a', '#6a2c2c', '#1c1e21', '#3c4a40',
    '#b5a68c', '#596470', '#7d8186'];
  var CAR_KINDS = [['sedan', 0.36], ['suv', 0.24], ['hatch', 0.16], ['van', 0.1], ['taxi', 0.14]];
  var MIN_GAP = 3.5;                       // car lengths between neighbours in a lane

  function carSchedule(seed, n, span) {
    span = span || DECK_LEN;
    var out = [];
    if (!n) return out;
    var rnd = prng(seed);
    [1, -1].forEach(function (dir, li) {
      var k = li ? Math.floor(n / 2) : Math.ceil(n / 2);
      if (!k) return;
      var speed = 1.5 + rnd() * 0.8;               // car lengths per second (~30-45 km/h)
      var cycle = Math.max(span + 18 + rnd() * 30, k * MIN_GAP);
      var slot = cycle / k, jitter = Math.max(0, slot - MIN_GAP), base = rnd() * cycle;
      for (var j = 0; j < k; j++) {
        var pick = rnd(), kind = CAR_KINDS[0][0], acc = 0;
        for (var q = 0; q < CAR_KINDS.length; q++) {
          acc += CAR_KINDS[q][1];
          if (pick < acc) { kind = CAR_KINDS[q][0]; break; }
        }
        out.push({ dir: dir, lane: li, speed: speed, cycle: cycle, span: span,
          offset: (base + j * slot + rnd() * jitter) % cycle, kind: kind,
          color: kind === 'taxi' ? '#d9a425' : CAR_COLORS[Math.floor(rnd() * CAR_COLORS.length)],
          scale: 0.94 + rnd() * 0.12 });
      }
    });
    return out;
  }

  function carAt(car, s) {
    var p = (car.offset + car.speed * s) % car.cycle;
    if (p > car.span) return -1;
    return car.dir > 0 ? p : car.span - p;
  }

  /* ---------------- Union Jack ---------------- */

  var UJ = { blue: '#012169', red: '#C8102E', white: '#FFFFFF' };

  // Band along a->b between offsets o1..o2 on the normal (-dy, dx); ea/eb extend the ends.
  function band(ax, ay, bx, by, o1, o2, ea, eb) {
    var dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy);
    dx /= l; dy /= l;
    var nx = -dy, ny = dx;
    ax -= dx * ea; ay -= dy * ea; bx += dx * eb; by += dy * eb;
    return [[ax + nx * o1, ay + ny * o1], [bx + nx * o1, by + ny * o1],
      [bx + nx * o2, by + ny * o2], [ax + nx * o2, ay + ny * o2]];
  }

  // Flag of the United Kingdom on a w x h field, widths in units of h/30 (the 30 x 60 pattern):
  // white saltire 6, counterchanged red saltire 2 (broad white above the red at the hoist),
  // white cross 10, red cross 6.
  function unionJackPaths(w, h) {
    var u = h / 30, cx = w / 2, cy = h / 2, e = 3 * u;
    var out = [{ fill: UJ.blue, pts: [[0, 0], [w, 0], [w, h], [0, h]] }];
    out.push({ fill: UJ.white, pts: band(0, 0, w, h, -3 * u, 3 * u, e, e) });
    out.push({ fill: UJ.white, pts: band(0, h, w, 0, -3 * u, 3 * u, e, e) });
    [[0, 0], [w, 0], [w, h], [0, h]].forEach(function (k) {
      out.push({ fill: UJ.red, pts: band(cx, cy, k[0], k[1], -2 * u, 0, 0, e) });
    });
    out.push({ fill: UJ.white, pts: [[cx - 5 * u, 0], [cx + 5 * u, 0], [cx + 5 * u, h], [cx - 5 * u, h]] });
    out.push({ fill: UJ.white, pts: [[0, cy - 5 * u], [w, cy - 5 * u], [w, cy + 5 * u], [0, cy + 5 * u]] });
    out.push({ fill: UJ.red, pts: [[cx - 3 * u, 0], [cx + 3 * u, 0], [cx + 3 * u, h], [cx - 3 * u, h]] });
    out.push({ fill: UJ.red, pts: [[0, cy - 3 * u], [w, cy - 3 * u], [w, cy + 3 * u], [0, cy + 3 * u]] });
    return out;
  }

  /* ---------------- river, title, boat timing ---------------- */

  // Horizontal (dx) and sampling (dy) offset in image px for the river strip at page height y:
  // calm at the quay, larger and longer ripples toward the viewer, crests running toward the viewer.
  function waterShift(y, s) {
    var top = SPOTS.river[1];
    var d = Math.max(0, Math.min(1, (y - top) / (1 - top)));
    var a = 0.35 + 4.4 * Math.pow(d, 1.25);
    var ph = 60 * Math.sqrt(d);
    return {
      dx: a * (0.62 * Math.sin(ph - 2.2 * s) + 0.38 * Math.sin(1.73 * ph + 1.35 * s + 1.1)),
      dy: (0.25 + 1.6 * d) * Math.sin(0.83 * ph - 1.7 * s + 0.4),
      a: a
    };
  }

  var TITLE = { first: 2200, every: 9000, flag: 4200, sheenAt: 5600, sheen: 1700 };
  function titlePhase(t) {
    var out = { flag: null, sheen: null };
    if (t < TITLE.first) return out;
    var c = (t - TITLE.first) % TITLE.every;
    if (c < TITLE.flag) out.flag = c / TITLE.flag;
    else if (c >= TITLE.sheenAt && c < TITLE.sheenAt + TITLE.sheen) out.sheen = (c - TITLE.sheenAt) / TITLE.sheen;
    return out;
  }

  var BOAT = { first: 14, every: 90, cross: 34, y: 0.952, len: 0.05 };
  function boatAt(s) {
    if (s < BOAT.first) return null;
    var c = (s - BOAT.first) % BOAT.every;
    if (c >= BOAT.cross) return null;
    return { x: 1.06 - (c / BOAT.cross) * 1.12, y: BOAT.y, len: BOAT.len, dir: -1 };
  }

  EB.cover = { twinkleSchedule: twinkleSchedule, isCoverVisible: isCoverVisible,
    deckPoint: deckPoint, carSchedule: carSchedule, carAt: carAt, unionJackPaths: unionJackPaths,
    waterShift: waterShift, titlePhase: titlePhase, boatAt: boatAt,
    BUILDINGS: BUILDINGS, SPOTS: SPOTS, PIER: PIER, DECK_LEN: DECK_LEN, frames: 0 };
  if (typeof module !== 'undefined') module.exports = EB.cover;
  if (typeof document === 'undefined') return;

  var TWINKLES = twinkleSchedule(8, 42);
  var CARS = carSchedule(1883, 12);        // the year the bridge opened
  var WAVES = (function () {               // wavelets and glints drifting with the current (left to right)
    var rnd = prng(2048), out = [];
    for (var i = 0; i < 78; i++) {
      var d = 0.02 + rnd() * 0.96;
      out.push({ x: rnd(), d: d, dark: i % 3 === 0,
        len: 0.01 + 0.036 * d + rnd() * 0.01, speed: 0.004 + 0.012 * d + rnd() * 0.003,
        period: 2.2 + rnd() * 3, phase: rnd() });
    }
    return out;
  })();
  var FRAME_MS = 1000 / 30, TILT_MAX = 4, INTRO_KEY = 'eb8:cover-intro';

  var S = null;            // mounted state: {page, layer, fx, sheen, ...}
  var raf = 0, introShown = false, needSize = true;

  function mq(q) { return !!(root.matchMedia && root.matchMedia(q).matches); }
  function reduced() { return mq('(prefers-reduced-motion: reduce)'); }
  function make(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }

  function sprite(size, stops, sx) {       // pre-rendered radial glow, drawn scaled each frame
    var c = make('canvas');
    c.width = size * (sx || 1); c.height = size;
    var g = c.getContext('2d'), h = size / 2;
    g.setTransform(sx || 1, 0, 0, 1, 0, 0);
    var grad = g.createRadialGradient(h, h, 0, h, h, h);
    stops.forEach(function (s) { grad.addColorStop(s[0], s[1]); });
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  function raysSprite(size) {
    var c = make('canvas'), g = c.getContext('2d'), h = size / 2, rnd = prng(77);
    c.width = c.height = size;
    g.translate(h, h);
    g.globalCompositeOperation = 'lighter';
    for (var i = 0; i < 14; i++) {
      var len = h * (0.55 + rnd() * 0.45), wid = h * (0.012 + rnd() * 0.02);
      var grad = g.createLinearGradient(0, 0, len, 0);
      grad.addColorStop(0, 'rgba(255,250,235,0.55)');
      grad.addColorStop(1, 'rgba(255,240,210,0)');
      g.save();
      g.rotate(i / 14 * Math.PI * 2 + rnd() * 0.2);
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(0, -wid); g.lineTo(len, 0); g.lineTo(0, wid);
      g.fill();
      g.restore();
    }
    return c;
  }

  var SPR = null;
  function sprites() {
    if (SPR) return SPR;
    SPR = {
      sun: sprite(128, [[0, 'rgba(255,255,245,0.9)'], [0.25, 'rgba(255,244,214,0.45)'],
        [0.6, 'rgba(255,214,150,0.12)'], [1, 'rgba(255,200,130,0)']]),
      rays: raysSprite(256),
      window: sprite(32, [[0, 'rgba(255,236,180,1)'], [0.3, 'rgba(255,200,110,0.65)'],
        [1, 'rgba(255,170,70,0)']]),
      glint: sprite(32, [[0, 'rgba(255,255,250,0.95)'], [0.35, 'rgba(255,246,220,0.45)'],
        [1, 'rgba(255,236,200,0)']]),
      ripple: sprite(32, [[0, 'rgba(14,34,58,0.9)'], [0.45, 'rgba(14,34,58,0.4)'], [1, 'rgba(14,34,58,0)']]),
      head: sprite(32, [[0, 'rgba(255,252,236,1)'], [0.25, 'rgba(255,236,190,0.6)'],
        [1, 'rgba(255,220,160,0)']]),
      tail: sprite(32, [[0, 'rgba(255,90,70,1)'], [0.3, 'rgba(230,30,20,0.55)'], [1, 'rgba(200,0,0,0)']])
    };
    return SPR;
  }

  /* ---------------- mounting ---------------- */

  function mount(pages) {
    unmount();
    if (!isCoverVisible(pages) || reduced()) return;
    var page = document.querySelector('.eb-page[data-page="0"]');
    if (!page) return;
    var layer = make('div', 'eb-cover');
    layer.setAttribute('aria-hidden', 'true');
    var fx = make('canvas', 'eb-cover-fx');
    var sheen = make('canvas', 'eb-cover-sheen');
    var C = root.COVER, rect = C && C.titleRect;
    layer.appendChild(fx);
    if (rect) {
      sheen.style.left = rect[0] * 100 + '%';
      sheen.style.top = rect[1] * 100 + '%';
      sheen.style.width = (rect[2] - rect[0]) * 100 + '%';
      sheen.style.height = (rect[3] - rect[1]) * 100 + '%';
      layer.appendChild(sheen);
    }
    var beacon = make('div', 'eb-cover-beacon');
    beacon.style.left = SPOTS.beacon.x * 100 + '%';
    beacon.style.top = SPOTS.beacon.y * 100 + '%';
    layer.appendChild(beacon);
    layer.appendChild(birds());
    var img = page.querySelector('img');
    if (img && img.parentNode === page) page.insertBefore(layer, img.nextSibling);
    else page.appendChild(layer);

    var mask = null;
    if (C && C.titleMask) { mask = new Image(); mask.src = C.titleMask; }
    S = { page: page, layer: layer, fx: fx, sheen: rect ? sheen : null, mask: mask, img: img,
      ctx: fx.getContext('2d'), sctx: rect ? sheen.getContext('2d') : null, rect: rect,
      w: 0, h: 0, dpr: 1, t0: 0, drawn: 0, skew: 0, sheenOn: false, flag: null,
      tilt: { x: 0, y: 0, tx: 0, ty: 0, on: false } };
    intro(page);
    bindTilt(S);
    needSize = true;
    start();
  }

  function unmount() {
    stop();
    if (!S) return;
    if (S.unbind) S.unbind();
    S.page.style.transform = '';
    if (S.layer.parentNode) S.layer.parentNode.removeChild(S.layer);
    S = null;
  }

  function birds() {
    var box = make('div', 'eb-cover-birds');
    [[0.12, 0, 1], [0.34, -1.4, 0.85], [0.05, -2.3, 0.75], [0.48, -3.6, 0.9]].forEach(function (b, i) {
      var lane = make('div', 'eb-cover-bird');
      lane.style.animationDelay = b[1] + 's';
      lane.innerHTML = '<svg viewBox="0 0 24 10" style="top:' + b[0] * 100 + '%;width:' +
        (1.7 * b[2]).toFixed(2) + '%;animation-delay:' + (-0.37 * i).toFixed(2) + 's">' +
        '<path d="M1 7.5C4 3.5 8 3 12 7c4-4 8-3.5 11 .5"/></svg>';
      box.appendChild(lane);
    });
    return box;
  }

  function intro(page) {
    if (introShown) return;
    try {
      if (root.sessionStorage.getItem(INTRO_KEY)) { introShown = true; return; }
      root.sessionStorage.setItem(INTRO_KEY, '1');
    } catch (e) { /* storage blocked: once per page load */ }
    introShown = true;
    page.classList.add('eb-cover-intro');
    page.addEventListener('animationend', function done(e) {
      if (e.target !== page) return;
      page.classList.remove('eb-cover-intro');
      page.removeEventListener('animationend', done);
    });
  }

  /* ---------------- tilt (desktop pointer only) ---------------- */

  function tiltAllowed() {
    var app = document.getElementById('eb-app');
    return mq('(hover: hover) and (pointer: fine)') && !reduced() &&
      !(app && app.classList.contains('eb-tool-draw')) &&
      !(EB.reader && EB.reader.getZoom && EB.reader.getZoom() > 1);
  }

  function bindTilt(st) {
    var t = st.tilt;
    function move(e) {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      if (!tiltAllowed()) { t.tx = t.ty = 0; return; }
      var r = st.page.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var nx = Math.max(-0.5, Math.min(0.5, (e.clientX - r.left) / r.width - 0.5));
      var ny = Math.max(-0.5, Math.min(0.5, (e.clientY - r.top) / r.height - 0.5));
      t.tx = nx * 2 * TILT_MAX;
      t.ty = -ny * 2 * TILT_MAX * 0.75;
    }
    function leave() { t.tx = t.ty = 0; }
    st.page.addEventListener('pointermove', move);
    st.page.addEventListener('pointerleave', leave);
    st.unbind = function () {
      st.page.removeEventListener('pointermove', move);
      st.page.removeEventListener('pointerleave', leave);
    };
  }

  function stepTilt(t, page, dt) {
    if (!tiltAllowed()) t.tx = t.ty = 0;
    var dx = t.tx - t.x, dy = t.ty - t.y;
    if (Math.abs(dx) < 0.005 && Math.abs(dy) < 0.005) {
      if (t.on && !t.tx && !t.ty) { t.x = t.y = 0; t.on = false; page.style.transform = ''; }
      return;
    }
    var k = 1 - Math.pow(0.92, Math.min(dt, 100) / 16.7);   // ~0.08 per 60 Hz frame
    t.x += dx * k;
    t.y += dy * k;
    t.on = true;
    page.style.transform = 'perspective(1600px) rotateY(' + t.x.toFixed(3) + 'deg) rotateX(' +
      t.y.toFixed(3) + 'deg)';
  }

  /* ---------------- drawing ---------------- */

  function size(st) {
    var w = st.page.clientWidth, h = st.page.clientHeight;
    var z = (EB.reader && EB.reader.getZoom && EB.reader.getZoom()) || 1;
    var dpr = Math.min(2, (root.devicePixelRatio || 1) * z);
    if (w === st.w && h === st.h && dpr === st.dpr) return;
    st.w = w; st.h = h; st.dpr = dpr;
    st.fx.width = Math.max(1, Math.round(w * dpr));
    st.fx.height = Math.max(1, Math.round(h * dpr));
    if (st.sheen) {
      st.sw = (st.rect[2] - st.rect[0]) * w;
      st.sh = (st.rect[3] - st.rect[1]) * h;
      st.sheen.width = Math.max(1, Math.round(st.sw * dpr));
      st.sheen.height = Math.max(1, Math.round(st.sh * dpr));
      st.sheenOn = true;   // canvas was reset: force a clear
      st.flag = null;      // flag sprite follows the title size
    }
  }

  function imgReady(img) { return !!(img && img.complete && img.naturalWidth); }

  function poly(g, pts, L, H) {
    g.beginPath();
    for (var i = 0; i < pts.length; i++) {
      if (i) g.lineTo(pts[i][0] * L, pts[i][1] * H); else g.moveTo(pts[i][0] * L, pts[i][1] * H);
    }
    g.closePath();
  }

  // The river band of the page image, redrawn in strips that sway with waterShift().
  function drawWater(g, st, t) {
    var img = st.img;
    if (!imgReady(img)) return;
    var w = st.w, h = st.h, iw = img.naturalWidth, ih = img.naturalHeight, kx = w / iw, ky = h / ih;
    var top = SPOTS.river[1], L = SPOTS.logo, s = t / 1000;
    g.save();
    g.beginPath();
    g.rect(0, top * h, w, h - top * h);
    g.rect(L[0] * w, L[1] * h, (L[2] - L[0]) * w, (L[3] - L[1]) * h);   // logo: leave the page image
    g.clip('evenodd');
    var y0 = top * ih, sh = (ih - y0) / 64;
    for (var y = y0; y < ih - 0.01; y += sh) {
      var q = waterShift((y + sh / 2) / ih, s);
      var sy = Math.max(0, Math.min(ih - sh, y + q.dy));
      g.drawImage(img, 0, sy, iw, sh, (q.dx - q.a) * kx, y * ky, (iw + 2 * q.a) * kx, sh * ky + 0.75);
    }
    g.restore();
  }

  function drawWaves(g, st, t, dark) {
    var w = st.w, h = st.h, sp = sprites(), L = SPOTS.logo, top = SPOTS.river[1], s = t / 1000;
    for (var j = 0; j < WAVES.length; j++) {
      var q = WAVES[j];
      if (q.dark !== dark) continue;
      var a = Math.sin((s / q.period + q.phase) * 2 * Math.PI);
      if (a <= 0.05) continue;
      var gx = (q.x + q.speed * s) % 1.1 - 0.05, gy = top + (0.008 + 0.99 * q.d) * (1 - top);
      if (gx > L[0] - q.len && gx < L[2] + q.len && gy > L[1] && gy < L[3]) continue;
      var gw = q.len * w, gh = Math.max(1.2, gw * (dark ? 0.1 : 0.15));
      g.globalAlpha = dark ? a * 0.32 : a * a * 0.7;
      g.drawImage(dark ? sp.ripple : sp.glint, gx * w - gw / 2, gy * h - gh / 2, gw, gh);
    }
    // slow, broad reflections of the low sun drifting downstream
    if (!dark) {
      for (var k = 0; k < 2; k++) {
        var rx = (0.15 + 0.55 * k + 0.004 * s) % 1.4 - 0.2, ry = top + (0.35 + 0.33 * k) * (1 - top);
        var rw = w * (0.28 + 0.06 * k), rh = h * (0.012 + 0.006 * k);
        g.globalAlpha = 0.09 + 0.04 * Math.sin(s * 0.5 + k * 2);
        g.drawImage(sp.sun, rx * w - rw / 2, ry * h - rh / 2, rw, rh);
      }
    }
    g.globalAlpha = 1;
  }

  function drawBoat(g, st, t) {
    var b = boatAt(t / 1000);
    if (!b) return;
    var w = st.w, h = st.h, s = t / 1000, sp = sprites();
    var L = b.len * w, H = L * 0.3, x = b.x * w, y = b.y * h + Math.sin(s * 2.1) * H * 0.05;
    g.save();
    g.translate(x, y);
    g.rotate(Math.sin(s * 1.6) * 0.012);
    g.scale(b.dir, 1);
    // reflection
    g.save();
    g.scale(1, -0.7);
    g.globalAlpha = 0.16;
    g.fillStyle = '#f2eee6';
    poly(g, [[-0.5, -0.36], [0.5, -0.42], [0.42, -0.04], [-0.46, 0]], L, H); g.fill();
    g.restore();
    g.globalAlpha = 1;
    g.fillStyle = '#efece5';                                  // hull
    poly(g, [[-0.5, -0.36], [0.5, -0.43], [0.42, -0.04], [-0.46, 0]], L, H); g.fill();
    g.fillStyle = '#1f2d44';                                  // boot stripe
    poly(g, [[-0.47, -0.1], [0.44, -0.13], [0.42, -0.04], [-0.46, 0]], L, H); g.fill();
    g.fillStyle = '#ddd8cf';                                  // cabin
    poly(g, [[-0.32, -0.36], [0.17, -0.38], [0.08, -0.78], [-0.3, -0.79]], L, H); g.fill();
    g.fillStyle = '#2a3642';                                  // cabin windows
    poly(g, [[-0.27, -0.5], [0.12, -0.51], [0.07, -0.67], [-0.26, -0.68]], L, H); g.fill();
    g.fillStyle = 'rgba(255,226,180,0.55)';                   // sunlit sheer line
    poly(g, [[-0.5, -0.36], [0.5, -0.43], [0.5, -0.38], [-0.5, -0.31]], L, H); g.fill();
    g.restore();
    // wake behind the stern and a bow wave (downstream of the boat = to its right here)
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (var i = 0; i < 6; i++) {
      var f = i / 6, wx = x - b.dir * (L * 0.5 + f * L * 2.2), ww = L * (0.5 + f * 1.3);
      g.globalAlpha = 0.42 * (1 - f) * (0.8 + 0.2 * Math.sin(s * 5 + i));
      g.drawImage(sp.glint, wx - ww / 2, y - H * (0.05 + f * 0.25), ww, H * (0.18 + f * 0.25));
      g.drawImage(sp.glint, wx - ww / 2, y + H * (0.02 + f * 0.2), ww, H * (0.16 + f * 0.2));
    }
    g.globalAlpha = 0.5;
    g.drawImage(sp.glint, x + b.dir * L * 0.45 - L * 0.12, y - H * 0.12, L * 0.24, H * 0.25);
    g.restore();
  }

  var KIND = {   // side profiles: x -0.5 (rear) .. 0.5 (front) of L, y 0 (road) .. -1 (roof) of H
    sedan: { l: 1, h: 1, wheel: 0.3,
      body: [[-0.5, -0.18], [-0.5, -0.52], [-0.42, -0.58], [-0.3, -0.6], [-0.18, -0.95], [0.1, -0.97],
        [0.25, -0.62], [0.46, -0.56], [0.5, -0.44], [0.5, -0.18]],
      glass: [[-0.16, -0.63], [-0.12, -0.88], [0.08, -0.9], [0.2, -0.63]] },
    hatch: { l: 0.86, h: 1.02, wheel: 0.32,
      body: [[-0.5, -0.18], [-0.5, -0.66], [-0.4, -0.96], [0.06, -0.97], [0.22, -0.62], [0.46, -0.56],
        [0.5, -0.44], [0.5, -0.18]],
      glass: [[-0.38, -0.66], [-0.32, -0.88], [0.04, -0.9], [0.17, -0.63]] },
    suv: { l: 1.05, h: 1.2, wheel: 0.31,
      body: [[-0.5, -0.15], [-0.5, -0.9], [-0.44, -0.98], [0.14, -0.98], [0.27, -0.64], [0.47, -0.59],
        [0.5, -0.45], [0.5, -0.15]],
      glass: [[-0.44, -0.65], [-0.41, -0.9], [0.12, -0.91], [0.22, -0.65]] },
    van: { l: 1.12, h: 1.32, wheel: 0.33,
      body: [[-0.5, -0.15], [-0.5, -0.95], [-0.46, -1], [0.3, -1], [0.41, -0.68], [0.5, -0.56], [0.5, -0.15]],
      glass: [[0.04, -0.7], [0.04, -0.92], [0.28, -0.92], [0.37, -0.7]] }
  };
  KIND.taxi = KIND.sedan;
  var CAR_BOOST = 1.12;                    // a touch larger than life, so the traffic reads on a phone

  function carGeom(car, P, w, h) {
    var K = KIND[car.kind], L = P.len * w * car.scale * K.l * CAR_BOOST, H = P.ht * w * car.scale * K.h * CAR_BOOST;
    var far = car.dir < 0;                 // the far lane: a little higher and smaller
    return { K: K, L: L * (far ? 0.96 : 1), H: H * (far ? 0.96 : 1), x: P.x * w,
      y: P.y * h - (far ? P.ht * w * 0.22 : 0), a: P.angle };
  }

  function drawCar(g, car, c) {
    var K = c.K, L = c.L, H = c.H;
    g.save();
    g.translate(c.x, c.y);
    g.rotate(c.a);
    g.scale(car.dir, 1);
    g.fillStyle = '#141619';                                  // wheels
    g.beginPath();
    g.arc(-K.wheel * L, -0.17 * H, 0.17 * H, 0, 2 * Math.PI);
    g.arc(K.wheel * L, -0.17 * H, 0.17 * H, 0, 2 * Math.PI);
    g.fill();
    g.fillStyle = car.color;
    poly(g, K.body, L, H); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.28)';                         // shade under the beltline
    poly(g, [[-0.5, -0.18], [-0.5, -0.34], [0.5, -0.34], [0.5, -0.18]], L, H); g.fill();
    g.fillStyle = 'rgba(28,38,48,0.92)';                      // glass
    poly(g, K.glass, L, H); g.fill();
    g.fillStyle = 'rgba(255,228,186,0.42)';                   // low sun on the shoulder line
    poly(g, [[-0.49, -0.56], [0.47, -0.55], [0.47, -0.49], [-0.49, -0.5]], L, H); g.fill();
    if (car.kind === 'taxi') {
      g.fillStyle = '#f4ecd2';
      poly(g, [[-0.08, -0.97], [0.04, -0.97], [0.03, -1.1], [-0.07, -1.1]], L, H); g.fill();
    }
    g.fillStyle = '#fff4d6';                                  // headlamp
    poly(g, [[0.47, -0.5], [0.5, -0.5], [0.5, -0.4], [0.47, -0.4]], L, H); g.fill();
    g.fillStyle = '#b3261c';                                  // tail lamp
    poly(g, [[-0.5, -0.54], [-0.46, -0.54], [-0.46, -0.44], [-0.5, -0.44]], L, H); g.fill();
    g.restore();
  }

  function lampAt(c, dir, lx, ly) {
    var cs = Math.cos(c.a), sn = Math.sin(c.a), X = lx * c.L * dir, Y = ly * c.H;
    return [c.x + cs * X - sn * Y, c.y + sn * X + cs * Y];
  }

  function drawTraffic(g, st, t) {
    var w = st.w, h = st.h, s = t / 1000, list = [], img = st.img, sp = sprites();
    for (var i = 0; i < CARS.length; i++) {
      var u = carAt(CARS[i], s);
      if (u >= 0) list.push([CARS[i], carGeom(CARS[i], deckPoint(u), w, h)]);
    }
    if (!list.length) return;
    list.sort(function (a, b) { return a[0].dir - b[0].dir; });   // far lane first
    g.save();
    g.beginPath();                                                 // behind the tower's near pier
    g.rect(0, 0, w, h);
    g.rect(PIER[0] * w, PIER[2] * h, (PIER[1] - PIER[0]) * w, (PIER[3] - PIER[2]) * h);
    g.clip('evenodd');
    list.forEach(function (it) { drawCar(g, it[0], it[1]); });
    if (imgReady(img)) {                   // the truss lattice and suspender cables in front of the cars
      var kx = img.naturalWidth / w, ky = img.naturalHeight / h;
      g.globalAlpha = 0.26;
      list.forEach(function (it) {
        var c = it[1], r = c.L * 0.6 + 2, x0 = c.x - r, y0 = c.y - c.H * 1.4 - 2 - Math.abs(Math.sin(c.a)) * r;
        var bw = 2 * r, bh = c.H * 1.5 + 4 + 2 * Math.abs(Math.sin(c.a)) * r;
        g.drawImage(img, x0 * kx, y0 * ky, bw * kx, bh * ky, x0, y0, bw, bh);
      });
    }
    g.globalCompositeOperation = 'lighter';
    list.forEach(function (it) {
      var car = it[0], c = it[1], toUs = car.dir < 0;  // oncoming cars show headlamps, the others tail lamps
      var hp = lampAt(c, car.dir, 0.5, -0.45), tp = lampAt(c, car.dir, -0.5, -0.49);
      var hr = Math.max(3, c.H * (toUs ? 1.3 : 0.8)), tr = Math.max(2.5, c.H * (toUs ? 0.6 : 1));
      g.globalAlpha = toUs ? 0.85 : 0.45;
      g.drawImage(sp.head, hp[0] - hr / 2, hp[1] - hr / 2, hr, hr);
      g.globalAlpha = toUs ? 0.4 : 0.75;
      g.drawImage(sp.tail, tp[0] - tr / 2, tp[1] - tr / 2, tr, tr);
    });
    g.restore();
  }

  function drawScene(st, t) {
    var g = st.ctx, w = st.w, h = st.h, sp = sprites();
    g.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, w, h);
    g.save();
    g.beginPath();
    g.rect(0, SPOTS.photoTop * h, w, h);   // never above the white stripe (title band)
    g.clip();

    drawWater(g, st, t);
    drawWaves(g, st, t, true);
    drawBoat(g, st, t);
    drawTraffic(g, st, t);

    g.globalCompositeOperation = 'lighter';
    drawWaves(g, st, t, false);

    // sun: breathing glow and slowly turning rays
    var sx = SPOTS.sun.x * w, sy = SPOTS.sun.y * h, pulse = 0.5 + 0.5 * Math.sin(t / 4000 * 2 * Math.PI);
    var gr = w * (0.085 + 0.015 * pulse);
    g.globalAlpha = 0.35 + 0.25 * pulse;
    g.drawImage(sp.sun, sx - gr, sy - gr, gr * 2, gr * 2);
    var rr = w * 0.1;
    g.save();
    g.translate(sx, sy);
    g.rotate(t / 60000 * 2 * Math.PI);
    g.globalAlpha = 0.28 + 0.14 * pulse;
    g.drawImage(sp.rays, -rr, -rr, rr * 2, rr * 2);
    g.restore();

    // window lights
    var ws = Math.max(5, w * 0.014);
    for (var i = 0; i < TWINKLES.length; i++) {
      var p = TWINKLES[i], v = Math.sin((t / 1000 / p.period + p.phase) * 2 * Math.PI);
      if (v <= 0.05) continue;
      g.globalAlpha = Math.pow(v, 3) * 0.95;
      g.drawImage(sp.window, p.x * w - ws / 2, p.y * h - ws / 2, ws, ws);
    }
    g.restore();
  }

  /* ---------------- title: Union Jack wave and sheen ---------------- */

  function flagSprite(st, fw, fh) {
    var dpr = st.dpr, W = Math.min(2400, Math.round(fw * dpr)), H = Math.round(W * fh / fw);
    if (st.flag && st.flag.width === W && st.flag.height === H) return st.flag;
    var c = make('canvas'), g = c.getContext('2d');
    c.width = W; c.height = H;
    g.beginPath(); g.rect(0, 0, W, H); g.clip();
    unionJackPaths(W, H).forEach(function (p) {
      g.fillStyle = p.fill;
      poly(g, p.pts, 1, 1);
      g.fill();
    });
    st.flag = c;
    return c;
  }

  function drawFlag(st, t, p) {
    var g = st.sctx, w = st.sw, h = st.sh, s = t / 1000;
    var fh = h * 1.1, fw = fh * 2, F = flagSprite(st, fw, fh), k = F.width / fw;
    var e = 0.5 - 0.5 * Math.cos(Math.PI * p), fx = -fw + e * (w + fw), fy = (h - fh) / 2;
    var N = Math.min(240, Math.ceil(fw / 3)), sl = fw / N, amp = h * 0.045, wave = 1.6, om = 3.2;
    g.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, w, h);
    st.sheenOn = true;
    for (var j = 0; j < N; j++) {                      // the cloth ripples as it flows through
      var sx = j * sl, x = fx + sx;
      if (x > w || x + sl < 0) continue;
      var dy = amp * Math.sin(2 * Math.PI * wave * sx / fw - om * s);
      g.drawImage(F, sx * k, 0, sl * k + 1, F.height, x, fy + dy, sl + 0.6, fh);
    }
    g.globalCompositeOperation = 'source-atop';       // light on the crests, shade in the troughs
    var sh = g.createLinearGradient(fx, 0, fx + fw, 0);
    for (var q = 0; q <= 24; q++) {
      var v = Math.cos(2 * Math.PI * wave * q / 24 - om * s);
      sh.addColorStop(q / 24, v > 0 ? 'rgba(255,255,255,' + (0.2 * v).toFixed(3) + ')' :
        'rgba(0,8,30,' + (-0.3 * v).toFixed(3) + ')');
    }
    g.fillStyle = sh;
    g.fillRect(Math.max(0, fx), 0, Math.min(w, fx + fw) - Math.max(0, fx), h);
    g.globalCompositeOperation = 'destination-in';    // soft leading and trailing edges
    var fe = g.createLinearGradient(fx, 0, fx + fw, 0);
    fe.addColorStop(0, 'rgba(0,0,0,0)');
    fe.addColorStop(0.22, 'rgba(0,0,0,0.86)');
    fe.addColorStop(0.78, 'rgba(0,0,0,0.86)');
    fe.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = fe;
    g.fillRect(0, 0, w, h);
    g.drawImage(st.mask, 0, 0, w, h);                 // letters only
    g.globalCompositeOperation = 'source-over';
  }

  function drawSheen(st, p) {
    var g = st.sctx, w = st.sw, h = st.sh;
    g.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    st.sheenOn = true;
    var e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    var bw = w * 0.16, cx = -bw * 2 + e * (w + bw * 4);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, w, h);
    g.save();
    g.translate(cx, h / 2);
    g.transform(1, 0, -0.45, 1, 0, 0);     // slanted band
    var grad = g.createLinearGradient(-bw, 0, bw, 0);
    grad.addColorStop(0, 'rgba(255,196,120,0)');
    grad.addColorStop(0.38, 'rgba(255,190,115,0.42)');
    grad.addColorStop(0.5, 'rgba(255,232,190,0.62)');
    grad.addColorStop(0.62, 'rgba(247,176,110,0.42)');
    grad.addColorStop(1, 'rgba(255,196,120,0)');
    g.fillStyle = grad;
    g.fillRect(-bw, -h, bw * 2, h * 2);
    g.restore();
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(st.mask, 0, 0, w, h);
    g.globalCompositeOperation = 'source-over';
  }

  function drawTitle(st, t) {
    if (!st.sctx || !st.mask || !st.mask.complete || !st.mask.naturalWidth) return;
    var ph = titlePhase(t);
    if (ph.flag !== null) drawFlag(st, t, ph.flag);
    else if (ph.sheen !== null) drawSheen(st, ph.sheen);
    else if (st.sheenOn) {
      st.sctx.setTransform(1, 0, 0, 1, 0, 0);
      st.sctx.globalCompositeOperation = 'source-over';
      st.sctx.clearRect(0, 0, st.sheen.width, st.sheen.height);
      st.sheenOn = false;
    }
  }

  function frame(ts) {
    raf = 0;
    var st = S;
    if (!st || !st.fx.isConnected || document.hidden) { stop(); return; }
    if (!st.t0) { st.t0 = st.last = ts; st.drawn = ts - FRAME_MS; }
    var dt = ts - st.last;
    st.last = ts;
    if (ts - st.drawn >= FRAME_MS - 4) {   // canvases at <= 30 fps
      st.drawn = ts;
      if (needSize || EB.cover.frames % 30 === 0) { needSize = false; size(st); }
      var t = ts - st.t0 + st.skew;
      drawScene(st, t);
      drawTitle(st, t);
      EB.cover.frames++;
    }
    stepTilt(st.tilt, st.page, dt);
    raf = root.requestAnimationFrame(frame);
  }

  function start() {
    if (raf || !S || document.hidden || !S.fx.isConnected) return;
    raf = root.requestAnimationFrame(frame);
  }

  function stop() {
    if (raf) root.cancelAnimationFrame(raf);
    raf = 0;
  }

  EB.cover.running = function () { return !!raf; };
  EB.cover.seek = function (ms) {          // jump the cover clock (verification, screenshots)
    if (S && S.t0) S.skew = ms - (S.last - S.t0);
  };

  if (EB.reader && EB.reader.onPageChange) {
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop(); else start();
    });
    root.addEventListener('resize', function () { needSize = true; });
    EB.reader.onPageChange(mount);
  }
})(typeof window !== 'undefined' ? window : globalThis);
