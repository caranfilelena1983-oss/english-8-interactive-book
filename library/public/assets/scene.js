/* Line-art panorama for the Teacher Library: Statue of Liberty, Brooklyn Bridge and the
   Manhattan skyline (echoing the English 8 cover), a school bus on the riverside road, gulls,
   and a small stars-and-stripes ribbon that waves gently.

   - Strokes draw themselves once (stroke-dasharray = own length, CSS animates stroke-dashoffset).
   - Gentle parallax: skyline far, bridge mid, statue near; the sun follows the pointer slowly.
     Without a mouse (phones, boards) the layers drift slowly on their own.
   - Interactive scene (data-scene="interactive", the sign-in page): the statue, the bridge,
     One World Trade Center, the sun and the bus are buttons (mouse, touch and keyboard) with a
     small bilingual fact card; the bus brakes and beeps, the sun switches day / evening (windows
     and the bridge lights come on), gulls scatter from the pointer, a paper plane passes now and then.
   - Motion runs on requestAnimationFrame, pauses when the tab is hidden or the scene is off screen.
   - prefers-reduced-motion: drawn at once and still; the buttons and cards still work.

   Markup: <div class="scene" data-scene[="interactive"]></div>   <span class="ribbon" data-ribbon></span> */
import { placeCard } from './lib.js';

const NS = 'http://www.w3.org/2000/svg';
const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
const finePointer = window.matchMedia ? window.matchMedia('(hover: hover) and (pointer: fine)') : { matches: false };

// ------------------------------------------------------------------ facts (EN + RU + RO)
const FACTS = {
  liberty: {
    label: 'Statue of Liberty', tag: '1886',
    en: 'A gift from the people of France, unveiled in 1886. Her tablet reads July 4, 1776.',
    ru: 'Статуя Свободы — подарок народа Франции, открыта в 1886 году.',
    ro: 'Statuia Libertății — un dar al poporului francez, inaugurată în 1886.',
  },
  bridge: {
    label: 'Brooklyn Bridge', tag: '1883',
    en: 'Opened in 1883 and for 20 years the longest suspension bridge in the world.',
    ru: 'Бруклинский мост открыт в 1883 году; 20 лет он был самым длинным подвесным мостом в мире.',
    ro: 'Podul Brooklyn, deschis în 1883, a fost 20 de ani cel mai lung pod suspendat din lume.',
  },
  wtc: {
    label: 'One World Trade Center', tag: '1,776 ft',
    en: 'The tallest building in the USA: 1,776 feet (541 m), for 1776, the year of the Declaration of Independence.',
    ru: 'Самое высокое здание США: 1776 футов (541 м) — в честь 1776 года, года Декларации независимости.',
    ro: 'Cea mai înaltă clădire din SUA: 1.776 de picioare (541 m), în cinstea anului 1776.',
  },
  bus: {
    label: 'School bus', tag: '≈ 480,000',
    en: 'About 480,000 yellow school buses take American children to school. The colour is called “School Bus Yellow”.',
    ru: 'В США около 480 000 жёлтых школьных автобусов.',
    ro: 'În SUA circulă aproximativ 480.000 de autobuze școlare galbene.',
  },
  sun: {
    label: 'Day or evening', tag: 'Click the sun',
    en: 'Switch the city between day and evening: the windows and the bridge lights come on.',
    ru: 'Нажмите на солнце: день или вечер — в окнах и на мосту зажгутся огни.',
    ro: 'Apăsați pe soare: zi sau seară — se aprind luminile în ferestre și pe pod.',
  },
};

// ------------------------------------------------------------------ helpers
function el(name, attrs, parent) {
  const n = document.createElementNS(NS, name);
  for (const k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}
/** A self-drawing stroke: cls = line classes, d = path data, delay/duration in seconds. */
function stroke(parent, d, cls, delay, dur) {
  return el('path', {
    d, class: 'draw ' + cls,
    style: '--d:' + (delay || 0).toFixed(2) + 's;--t:' + (dur || 2.4).toFixed(2) + 's',
  }, parent);
}
function r1(v) { return Math.round(v * 10) / 10; }
/** deterministic 0..1 noise, so the lit windows are the same on every visit */
function hash01(i) { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

/** A landmark button: focusable group with a generous invisible hit area and a focus ring. */
function hotspot(parent, id, hitD) {
  const g = el('g', {
    class: 'hot', tabindex: '0', role: 'button', 'data-hot': id,
    'aria-label': FACTS[id].label, 'aria-describedby': 'tl-fact-' + id,
  }, parent);
  el('path', { d: hitD, class: 'ring' }, g);
  el('path', { d: hitD, class: 'hit' }, g);
  return g;
}
function rectD(x, y, w, h, r) {
  return 'M' + (x + r) + ' ' + y + 'H' + (x + w - r) + 'Q' + (x + w) + ' ' + y + ' ' + (x + w) + ' ' + (y + r)
    + 'V' + (y + h - r) + 'Q' + (x + w) + ' ' + (y + h) + ' ' + (x + w - r) + ' ' + (y + h)
    + 'H' + (x + r) + 'Q' + x + ' ' + (y + h) + ' ' + x + ' ' + (y + h - r)
    + 'V' + (y + r) + 'Q' + x + ' ' + y + ' ' + (x + r) + ' ' + y + 'Z';
}

// ------------------------------------------------------------------ panorama
const W = 1440, H = 320, SHORE = 262, ROAD = 296, DECK = 206;

function buildScene(host, interactive) {
  const svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'xMidYMax slice', focusable: 'false' });
  if (interactive) {
    svg.setAttribute('role', 'group');
    svg.setAttribute('aria-label', 'New York in lines: landmarks with short facts');
  } else {
    svg.setAttribute('aria-hidden', 'true');
  }
  const defs = el('defs', {}, svg);
  const grad = el('linearGradient', { id: 'tl-dusk', x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
  el('stop', { offset: '0', 'stop-color': '#f7b572', 'stop-opacity': '0' }, grad);
  el('stop', { offset: '.82', 'stop-color': '#f7b572', 'stop-opacity': '.2' }, grad);
  el('stop', { offset: '1', 'stop-color': '#5db4cf', 'stop-opacity': '.08' }, grad);
  // evening wash: invisible by day
  el('rect', { x: -200, y: 0, width: W + 400, height: H, fill: 'url(#tl-dusk)', class: 'dusk' }, svg);

  // moon and a few small stars (evening only)
  const night = el('g', { class: 'night' }, svg);
  const moon = el('g', {}, night);
  el('path', { d: 'M0 -13A13 13 0 1 0 9 9.4A10 10 0 1 1 0 -13Z', class: 'ln ln-moon' }, moon);
  [[-46, 10], [-28, -18], [38, 22], [60, -6]].forEach(function (p) {
    el('path', { d: 'M' + p[0] + ' ' + (p[1] - 3.2) + 'l.9 2.3 2.3 .9-2.3 .9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z', class: 'fill-navy star' }, moon);
  });

  // sun (peach, like the cover band): outer group = parallax, inner = day/evening position
  const sunWrap = el('g', {}, svg);
  const sunOuter = el('g', {}, sunWrap);
  const sunInner = el('g', { class: 'sun' }, sunOuter);
  const sunFace = el('g', { class: 'fade', style: '--d:1.6s' }, sunInner);
  el('circle', { cx: 1236, cy: 76, r: 30, class: 'sun-fill' }, sunFace);
  stroke(sunInner, 'M1206 76a30 30 0 1 0 60 0a30 30 0 1 0 -60 0', 'ln ln-peach sun-line', 1.5, 2.2);

  // far skyline (with windows for the evening)
  const far = el('g', {}, svg);
  const sky = [
    'M-60 262V214H30V196H58V262', 'M74 262V222H104V262', 'M382 262V228H408V210H432V262', 'M452 262V220H486V262',
    'M806 262V182H830V158H852V262', 'M864 262V168H896V262', 'M996 262V146H1026V262', 'M1036 262V176H1064V262',
    'M1198 262V164H1228V262', 'M1240 262V150H1254V126L1262 110L1270 126V150H1284V262', 'M1300 262V178H1334V262',
    'M1350 262V140H1374V120H1390V262', 'M1404 262V188H1500',
  ];
  sky.forEach(function (d, i) { stroke(far, d, 'ln ln-far', 1.0 + i * 0.05, 2.0); });
  const wins = el('g', { class: 'wins' }, far);
  let wi = 0;
  [[2, 222, 4, 4], [36, 204, 2, 6], [78, 230, 3, 3], [386, 236, 2, 2], [412, 218, 2, 4], [456, 228, 4, 3],
    [810, 190, 2, 7], [834, 166, 2, 9], [868, 176, 4, 8], [1000, 154, 4, 9], [1040, 184, 4, 7],
    [1202, 172, 4, 8], [1244, 158, 5, 9], [1304, 186, 4, 7], [1354, 148, 3, 10], [1408, 196, 6, 6]
  ].forEach(function (b) {
    for (let c = 0; c < b[2]; c++) {
      for (let r = 0; r < b[3]; r++) {
        wi++;
        if (hash01(wi) < 0.42) continue;
        el('rect', { x: b[0] + c * 7, y: b[1] + r * 7.4, width: 3.4, height: 4, class: 'win', style: '--wd:' + (hash01(wi * 3) * 1.4).toFixed(2) + 's' }, wins);
      }
    }
  });
  // One World Trade Center (between the towers, as on the cover)
  const wtc = hotspot(far, 'wtc', rectD(926, 34, 60, 230, 10));
  stroke(wtc, 'M934 262V214L944 98H968L978 214V262', 'ln ln-far', 0.9, 2.2);
  stroke(wtc, 'M944 98L956 214L968 98', 'ln ln-far', 1.3, 1.6);
  stroke(wtc, 'M956 98V42M950 98V92H962V98', 'ln ln-far', 1.8, 1.2);
  for (let k = 0; k < 14; k++) {
    if (hash01(k + 400) < 0.35) continue;
    const y = 112 + k * 7.2, half = 9 + (y - 98) * (12 / 116) - 3;
    el('rect', { x: r1(956 - half + 2), y: r1(y), width: 3, height: 4, class: 'win', style: '--wd:' + (0.3 + hash01(k) * 1.2).toFixed(2) + 's' }, wtc);
    el('rect', { x: r1(956 + half - 5), y: r1(y + 3.6), width: 3, height: 4, class: 'win', style: '--wd:' + (0.5 + hash01(k + 9) * 1.2).toFixed(2) + 's' }, wtc);
  }
  // the little red crane from the cover photo
  stroke(far, 'M880 168V122M868 126H912M880 122L868 126M880 122L912 126M906 126V138', 'ln ln-red ln-thin', 2.0, 1.4);

  // Brooklyn Bridge
  const mid = el('g', {}, svg);
  stroke(mid, 'M548 262V200H604V262M552 200V194H600V200', 'ln', 0.2, 1.6);                     // anchorage
  stroke(mid, 'M604 ' + DECK + 'H1500M604 ' + (DECK + 8) + 'H1500', 'ln', 0.1, 2.6);          // deck
  const br = hotspot(mid, 'bridge', rectD(696, 80, 112, 186, 12) + rectD(1096, 80, 112, 186, 12));
  [708, 1108].forEach(function (x, ti) {                                                     // towers
    const dl = 0.3 + ti * 0.25;
    stroke(br, 'M' + (x + 2) + ' 262V100H' + (x + 86) + 'V262', 'ln', dl, 2.2);
    stroke(br, 'M' + (x - 2) + ' 100H' + (x + 90) + 'M' + (x + 4) + ' 100V88H' + (x + 84) + 'V100M' + (x - 4) + ' 262H' + (x + 92), 'ln', dl + 0.4, 1.6);
    [x + 12, x + 50].forEach(function (a) {                                                  // gothic arches
      stroke(br, 'M' + a + ' ' + DECK + 'V140Q' + a + ' 120 ' + (a + 13) + ' 108Q' + (a + 26) + ' 120 ' + (a + 26) + ' 140V' + DECK, 'ln', dl + 0.7, 1.8);
    });
  });
  const cable = function (t) { return 96 + 400 * t * (1 - t); };                                // main span sag
  stroke(mid, 'M796 96Q952 296 1108 96', 'ln', 0.8, 2.4);
  stroke(mid, 'M604 198Q690 186 708 96', 'ln', 0.9, 1.8);
  stroke(mid, 'M1196 96Q1240 196 1500 198', 'ln', 1.0, 2.0);
  let hang = '';
  for (let x = 812; x < 1100; x += 14) {
    const y = cable((x - 796) / 312);
    if (y < DECK - 3) hang += 'M' + x + ' ' + r1(y) + 'V' + DECK;
  }
  for (let x = 618; x < 706; x += 14) hang += 'M' + x + ' ' + r1(198 - (x - 604) * 0.92 * Math.pow((x - 604) / 104, 1.8)) + 'V' + DECK;
  for (let x = 1210; x < W + 40; x += 14) {
    const t = (x - 1196) / 244, yy = 96 + (198 - 96) * (1 - Math.pow(1 - Math.min(t, 1), 2.2));
    if (yy < DECK - 3) hang += 'M' + x + ' ' + r1(yy) + 'V' + DECK;
  }
  stroke(mid, hang, 'ln ln-thin', 1.4, 2.0);
  let stays = '';                                                                              // the diagonal web
  [[796, [826, 856, 886, 916]], [708, [684, 660, 636]], [1108, [1078, 1048, 1018, 988]], [1196, [1222, 1250, 1278, 1306]]].forEach(function (s) {
    s[1].forEach(function (dx) { stays += 'M' + s[0] + ' 104L' + dx + ' ' + DECK; });
  });
  stroke(mid, stays, 'ln ln-thin', 1.6, 1.8);
  // the "necklace": small lamps along the main cable (evening only)
  const lamps = el('g', { class: 'lamps' }, mid);
  for (let k = 1; k < 16; k++) {
    const t = k / 16, x = (1 - t) * (1 - t) * 796 + 2 * (1 - t) * t * 952 + t * t * 1108;
    const y = (1 - t) * (1 - t) * 96 + 2 * (1 - t) * t * 296 + t * t * 96;
    el('circle', { cx: r1(x), cy: r1(y), r: 1.9, class: 'lamp', style: '--wd:' + (0.2 + k * 0.06).toFixed(2) + 's' }, lamps);
  }
  [[648, 190], [680, 160], [1236, 176], [1280, 188]].forEach(function (p, k) {
    el('circle', { cx: p[0], cy: p[1], r: 1.7, class: 'lamp', style: '--wd:' + (0.5 + k * 0.1).toFixed(2) + 's' }, lamps);
  });

  // Statue of Liberty on her island
  const near = el('g', {}, svg);
  const lib = hotspot(near, 'liberty', rectD(246, 24, 168, 242, 14));
  stroke(lib, 'M238 262L262 250H398L422 262', 'ln', 0.3, 1.4);
  stroke(lib, 'M292 250L297 204H363L368 250M288 204H372M290 198H370M288 204V198M372 204V198M300 198L304 182H356L360 198', 'ln', 0.5, 2.0);
  stroke(lib, 'M318 238V228Q322 221 326 228V238M334 238V228Q338 221 342 228V238', 'ln ln-thin', 1.2, 1.2);
  const st = 'ln ln-teal';
  stroke(lib, 'M314 182C312 160 316 140 318 120L320 108Q331 101 338 108C342 130 344 150 348 182M310 182H352', st, 0.9, 2.2);
  stroke(lib, 'M320 108L314 60M326 104L320 60M312 60H322M314 60L313 50H323L322 60', st, 1.3, 1.6);
  stroke(lib, 'M331 92a6 6 0 1 0 0.01 0M325 94L319 89M327 92L323 85M329 91L328 83M331 91V82.5M333 91L334 83M335 92L339 85M337 94L343 89', st, 1.5, 1.4);
  stroke(lib, 'M338 112L350 106L356 132L344 138Z', st, 1.7, 1.2);
  stroke(lib, 'M322 124C324 146 322 164 324 182M330 118C332 142 334 160 336 182M320 118L340 132', 'ln ln-teal ln-thin', 1.8, 1.6);
  const flame = el('path', { d: 'M318 50C312 44 315 38 318 32C321 38 324 44 318 50Z', class: 'fill-peach fade', style: '--d:2.6s' }, lib);

  // water + road (static ground)
  const water = el('g', { class: 'fade', style: '--d:.6s' }, svg); // fade-in and drift on separate groups
  const w1 = el('g', { class: 'water-drift' }, water);
  const w2 = el('g', { class: 'water-drift b' }, water);
  [[30, 270, 60], [150, 280, 34], [450, 272, 70], [610, 282, 40], [820, 270, 54], [980, 279, 80], [1260, 271, 46], [1370, 283, 50]].forEach(function (s, i) {
    el('path', { d: 'M' + s[0] + ' ' + s[1] + 'h' + s[2], class: 'water' }, i % 2 ? w2 : w1);
  });
  [[96, 287, 40], [260, 274, 54], [700, 276, 30], [1110, 286, 44]].forEach(function (s, i) {
    el('path', { d: 'M' + s[0] + ' ' + s[1] + 'h' + s[2], class: 'water' }, i % 2 ? w1 : w2);
  });
  stroke(svg, 'M-60 ' + SHORE + 'H' + (W + 60), 'ln ln-thin', 0, 2.6);
  stroke(svg, 'M-60 ' + ROAD + 'H' + (W + 60), 'ln', 0, 2.8);
  el('path', { d: 'M-52 ' + (ROAD + 13) + 'H' + (W + 60), class: 'lane fade', style: '--d:1.2s' }, svg);

  // gulls
  const gullsG = el('g', { class: 'fade', style: '--d:2.2s' }, svg);
  const gulls = [[420, 58, 1], [452, 44, 0.8], [1340, 132, 0.7], [600, 70, 0.75]].map(function (g, k) {
    const p = el('path', { class: 'ln ln-thin', d: '' }, gullsG);
    return { p, x: g[0], y: g[1], s: g[2], ox: 0, oy: 0, vx: 0, vy: 0, ph: k * 1.7, calm: 0 };
  });

  // paper plane with a dotted trail
  const planeG = el('g', { class: 'plane-g' }, svg);
  const trail = el('path', { class: 'trail', d: '' }, planeG);
  const plane = el('g', { class: 'plane' }, planeG);
  el('path', { d: 'M13 0L-11 -8L-5 0Z', class: 'ln fill-white', 'stroke-width': '1.2' }, plane);
  el('path', { d: 'M13 0L-5 0L-9 6Z', class: 'ln fill-white', 'stroke-width': '1.2' }, plane);

  // school bus (drawn facing right; its origin sits on the road line)
  const busG = el('g', { class: 'bus fade', style: '--d:1.8s' }, svg);
  const bus = interactive ? hotspot(busG, 'bus', rectD(-8, -52, 132, 58, 10)) : el('g', {}, busG);
  const body = el('g', { class: 'bus-body' }, bus);
  el('path', { d: 'M0 -10V-40Q0 -44 4 -44H84Q90 -44 92 -38L94 -28L110 -26Q114 -25 114 -21V-10Z', class: 'fill-peach' }, body);
  el('path', { d: 'M0 -10V-40Q0 -44 4 -44H84Q90 -44 92 -38L94 -28L110 -26Q114 -25 114 -21V-10Z', class: 'ln' }, body);
  let win = '';
  for (let wx = 6; wx < 74; wx += 13.5) win += 'M' + wx + ' -38h10v9h-10z';
  el('path', { d: win + 'M78 -38h8l3 10h-11z', class: 'ln fill-white', 'stroke-width': '1.2' }, body);
  el('path', { d: 'M0 -22H114M0 -18H114', class: 'ln ln-thin' }, body);
  el('path', { d: 'M18 -10a8 8 0 0 1 16 0M84 -10a8 8 0 0 1 16 0', class: 'ln fill-white' }, body);
  el('circle', { cx: 111, cy: -16, r: 1.6, class: 'fill-white ln head', 'stroke-width': '1' }, body);
  el('path', { d: 'M58 -16.5l2 -2h3l2 2v3l-2 2h-3l-2 -2z', class: 'fill-red' }, body); // stop arm
  const wheels = [26, 92].map(function (cx) {
    const g = el('g', {}, bus);
    el('circle', { cx, cy: -8, r: 7, class: 'ln fill-white' }, g);
    const spokes = el('path', { d: 'M' + (cx - 4.5) + ' -8H' + (cx + 4.5) + 'M' + cx + ' -12.5V-3.5', class: 'ln ln-thin' }, g);
    el('circle', { cx, cy: -8, r: 1.6, class: 'fill-navy' }, g);
    return { s: spokes, cx };
  });
  // "Beep!" speech bubble + two sound arcs at the front
  const beep = el('g', { class: 'beep' }, bus);
  el('path', { d: 'M86 -80H134Q140 -80 140 -74V-62Q140 -56 134 -56H106L98 -48L99 -56H86Q80 -56 80 -62V-74Q80 -80 86 -80Z', class: 'ln fill-white', 'stroke-width': '1.3' }, beep);
  const bt = el('text', { x: 110, y: -63.5, 'text-anchor': 'middle', class: 'beep-text' }, beep);
  bt.textContent = 'Beep!';
  el('path', { d: 'M120 -30q4 4 0 8M126 -33q7 7 0 14', class: 'ln ln-thin beep-arcs' }, beep);

  const old = host.querySelector(':scope > svg');
  if (old) old.remove();
  host.appendChild(svg); // after the hint line (if any)
  // dash = the stroke's own length, so each line traces itself (skipped for reduced motion)
  if (!reduce.matches) {
    const lines = svg.querySelectorAll('.draw');
    for (let li = 0; li < lines.length; li++) {
      const len = Math.ceil(lines[li].getTotalLength()) + 2;
      lines[li].style.strokeDasharray = len + ' ' + len;
      lines[li].style.strokeDashoffset = len;
    }
  }
  return {
    svg, host, interactive, far, mid, near, sunOuter, sunWrap, moon, bus: busG, busHot: bus, body, wheels, beep,
    gulls, flame, plane, trail, planeG,
    // motion state
    px: 0, busP: 0, busF: 1, busWait: 0, busHold: false, trailPts: [], planeT: -1, nextPlane: 7,
  };
}

// narrow screens show the statue + first tower instead of a tiny full panorama
function fitView(scene) {
  const narrow = scene.host.clientWidth < 720;
  const vb = narrow ? [222, 0, 776, H] : [0, 0, W, H];
  scene.svg.setAttribute('viewBox', vb.join(' '));
  scene.view = vb;
  scene.narrow = narrow;
  // keep the sun and the moon inside the narrow view
  scene.sunWrap.setAttribute('transform', narrow ? 'translate(-356 0)' : '');
  scene.moon.setAttribute('transform', narrow ? 'translate(612 46)' : 'translate(1408 42)');
}

// ------------------------------------------------------------------ ribbon
function buildRibbon(host) {
  const svg = el('svg', { viewBox: '0 0 132 26', 'aria-hidden': 'true', focusable: 'false' });
  const stripes = [];
  for (let i = 0; i < 7; i++) stripes.push(el('path', { class: i % 2 ? 'fill-white' : 'fill-red' }, svg));
  const canton = el('path', { class: 'fill-navy' }, svg);
  const stars = [];
  for (let i = 0; i < 6; i++) stars.push(el('circle', { r: 1.05, class: 'fill-white' }, svg));
  el('path', { d: 'M1 0V26', class: 'ln', 'stroke-width': '1.6' }, svg); // staff
  host.textContent = '';
  host.appendChild(svg);
  return { stripes, canton, stars };
}

function drawRibbon(r, time) {
  const X0 = 2, X1 = 130, TOP = 3, SH = 20 / 7, MID = TOP + 10;
  function off(x) { // fixed at the staff, more wave towards the tail
    const k = (x - X0) / (X1 - X0);
    return Math.sin(x * 0.075 - time * 2.1) * (0.6 + 2.6 * k) + Math.sin(x * 0.031 - time * 1.3) * 0.8 * k;
  }
  function tail(y) { return X1 - 9 * (1 - Math.abs(y - MID) / 10); } // swallowtail notch
  function band(y0, y1, xa, xbFn) {
    const top = [], bot = [], n = 18;
    const xb0 = xbFn(y0), xb1 = xbFn(y1);
    for (let j = 0; j <= n; j++) { const x = xa + (xb0 - xa) * j / n; top.push(r1(x) + ' ' + r1(y0 + off(x))); }
    for (let j = n; j >= 0; j--) { const x = xa + (xb1 - xa) * j / n; bot.push(r1(x) + ' ' + r1(y1 + off(x))); }
    return 'M' + top.join('L') + 'L' + bot.join('L') + 'Z';
  }
  for (let i = 0; i < 7; i++) {
    const y0 = TOP + i * SH, y1 = y0 + SH + (i < 6 ? 0.25 : 0);
    r.stripes[i].setAttribute('d', band(y0, y1, X0, tail));
  }
  r.canton.setAttribute('d', band(TOP, TOP + 4 * SH, X0, function () { return 44; }));
  for (let i = 0; i < 6; i++) {
    const sx = 9 + (i % 3) * 13 + (i > 2 ? 6 : 0), sy = TOP + 3.3 + (i > 2 ? 4.8 : 0);
    r.stars[i].setAttribute('cx', sx);
    r.stars[i].setAttribute('cy', r1(sy + off(sx)));
  }
}

// ------------------------------------------------------------------ motion helpers
function gullPath(x, y, s, flap) {
  const a = 5 * s, h = (4 + flap * 2.2) * s;
  return 'M' + r1(x - 2 * a) + ' ' + r1(y) + 'q' + r1(a) + ' ' + r1(-h) + ' ' + r1(2 * a) + ' 0q' + r1(a) + ' ' + r1(-h) + ' ' + r1(2 * a) + ' 0';
}
function busSpan(s) { return s.view[2] + 300; }
function placeBus(s, bob) {
  const bx = s.view[0] - 150 + Math.min(s.busP, busSpan(s));
  s.bus.setAttribute('transform', 'translate(' + r1(bx) + ' ' + r1(ROAD + (bob || 0)) + ')');
  const ang = (bx / 8) * 57.3 % 360;
  s.wheels.forEach(function (w) { w.s.setAttribute('transform', 'rotate(' + r1(ang) + ' ' + w.cx + ' -8)'); });
  return bx;
}
function placeStatic(s) {
  s.far.removeAttribute('transform');
  s.mid.removeAttribute('transform');
  s.near.removeAttribute('transform');
  s.sunOuter.removeAttribute('transform');
  if (!s.busPlaced) { s.busP = s.view[2] * 0.62 + 150; s.busPlaced = true; }
  placeBus(s, 0);
  s.gulls.forEach(function (g) { g.p.setAttribute('d', gullPath(g.x, g.y, g.s, 0.3)); });
  s.planeG.classList.remove('is-flying');
}

// ------------------------------------------------------------------ fact card + buttons
function setupInteraction(s) {
  const facts = document.createElement('div'); // the facts for screen readers (aria-describedby)
  facts.className = 'visually-hidden';
  Object.keys(FACTS).forEach(function (id) {
    const f = FACTS[id];
    const d = document.createElement('div');
    d.id = 'tl-fact-' + id;
    d.innerHTML = '<span></span> <span lang="ru"></span> <span lang="ro"></span>';
    d.children[0].textContent = f.en;
    d.children[1].textContent = f.ru;
    d.children[2].textContent = f.ro;
    facts.appendChild(d);
  });
  s.host.appendChild(facts);
  const live = document.createElement('p');
  live.className = 'visually-hidden';
  live.setAttribute('aria-live', 'polite');
  s.host.appendChild(live);

  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('aria-hidden', 'true'); // the same text is the button's description
  tip.hidden = true;
  tip.innerHTML = '<p class="tip-head"><span class="tip-title"></span><span class="tip-tag"></span></p>'
    + '<p class="tip-en"></p><p class="tip-tr" lang="ru"></p><p class="tip-tr" lang="ro"></p>';
  document.body.appendChild(tip);

  let openId = null, pinned = false, hideTimer = 0, showTimer = 0, beepTimer = 0, lastX = null;
  const sunHot = s.svg.querySelector('[data-hot="sun"]');

  function show(id, pin) {
    clearTimeout(hideTimer);
    const f = FACTS[id];
    const hot = s.svg.querySelector('[data-hot="' + id + '"]');
    tip.querySelector('.tip-title').textContent = f.label;
    tip.querySelector('.tip-tag').textContent = id === 'sun' ? (s.evening ? 'Evening' : 'Day') : f.tag;
    tip.querySelector('.tip-en').textContent = f.en;
    tip.querySelectorAll('.tip-tr')[0].textContent = f.ru;
    tip.querySelectorAll('.tip-tr')[1].textContent = f.ro;
    tip.dataset.for = id;
    const first = tip.hidden;
    tip.hidden = false;
    if (first) tip.classList.remove('is-on');
    let a = (id === 'bus' ? hot : hot.querySelector('.hit')).getBoundingClientRect(); // the bus: with its bubble
    if (id === 'bridge') { // anchor at the tower nearer to the pointer (keyboard: the first one)
      const tw = a.width * 112 / 512, right = lastX !== null && lastX > a.left + a.width / 2;
      a = right ? { left: a.right - tw, right: a.right, top: a.top, bottom: a.bottom }
        : { left: a.left, right: a.left + tw, top: a.top, bottom: a.bottom };
    }
    const grow = function (r) { return { left: r.left - 8, top: r.top - 8, right: r.right + 8, bottom: r.bottom + 8 }; };
    const card = document.querySelector('.login .card');
    const avoid = card ? [grow(card.getBoundingClientRect())] : [];
    const soft = Array.prototype.map.call(document.querySelectorAll('.login .side:not([hidden])'), function (n) { return grow(n.getBoundingClientRect()); });
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const pos = placeCard(a, { width: tip.offsetWidth, height: tip.offsetHeight },
      { bounds: { left: 12, top: 8, right: vw - 12, bottom: vh - 8 }, avoid, soft, gap: 10 });
    tip.style.left = Math.round(pos.left + window.scrollX) + 'px';
    tip.style.top = Math.round(pos.top + window.scrollY) + 'px';
    tip.dataset.side = pos.side;
    if (first) { void tip.offsetWidth; }
    tip.classList.add('is-on');
    pinned = !!pin || (pinned && openId === id);
    openId = id;
    s.svg.querySelectorAll('.hot').forEach(function (h) { h.classList.toggle('is-active', h === hot); });
    s.busHold = id === 'bus' || s.busHover || s.busFocus;
  }
  function hide() {
    clearTimeout(showTimer);
    tip.classList.remove('is-on');
    tip.hidden = true;
    openId = null;
    pinned = false;
    s.svg.querySelectorAll('.hot.is-active').forEach(function (h) { h.classList.remove('is-active'); });
    s.busHold = !!(s.busHover || s.busFocus);
  }
  function hideSoon() { if (!pinned) { clearTimeout(hideTimer); hideTimer = setTimeout(hide, 220); } }

  function beepNow() {
    s.beep.classList.remove('is-on');
    void s.beep.getBBox();
    s.beep.classList.add('is-on');
    clearTimeout(beepTimer);
    beepTimer = setTimeout(function () { s.beep.classList.remove('is-on'); }, 1700);
  }
  function setEvening(on) {
    s.evening = on;
    s.svg.classList.toggle('is-evening', on);
    sunHot.setAttribute('aria-pressed', String(on));
    live.textContent = on ? 'Evening · Вечер · Seara' : 'Day · День · Zi';
  }
  function activate(id) {
    if (id === 'sun') { setEvening(!s.evening); show('sun', true); return; }
    if (id === 'bus') {
      if (s.busOut) s.busP = s.view[2] * 0.55 + 150; // called from the keyboard while it was off screen
      s.busHold = true;
      beepNow();
      show('bus', true);
      return;
    }
    if (openId === id && pinned) hide(); else show(id, true);
  }

  s.svg.querySelectorAll('.hot').forEach(function (hot) {
    const id = hot.getAttribute('data-hot');
    hot.addEventListener('pointerdown', function (e) { lastX = e.clientX; });
    hot.addEventListener('pointerenter', function (e) {
      lastX = e.clientX;
      if (e.pointerType !== 'mouse') return;
      if (id === 'bus') { s.busHover = true; s.busHold = true; }
      clearTimeout(hideTimer);
      clearTimeout(showTimer);
      if (!pinned || openId === id) showTimer = setTimeout(function () { show(id, false); }, openId ? 0 : 90);
    });
    hot.addEventListener('pointerleave', function (e) {
      if (e.pointerType !== 'mouse') return;
      if (id === 'bus') { s.busHover = false; if (openId !== 'bus') s.busHold = !!s.busFocus; }
      clearTimeout(showTimer);
      hideSoon();
    });
    hot.addEventListener('click', function () { activate(id); });
    hot.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(id); }
    });
    hot.addEventListener('keydown', function () { lastX = null; });
    hot.addEventListener('focus', function () {
      if (id === 'bus') {
        s.busFocus = true;
        if (s.busOut) s.busP = s.view[2] * 0.55 + 150; // bring it back into view for the keyboard
        s.busHold = true;
      }
      if (hot.matches(':focus-visible')) show(id, false);
    });
    hot.addEventListener('blur', function () {
      if (id === 'bus') { s.busFocus = false; s.busHold = openId === 'bus' && pinned; }
      if (!pinned) hide();
    });
  });
  sunHot.setAttribute('aria-pressed', 'false');
  tip.addEventListener('pointerenter', function () { clearTimeout(hideTimer); });
  tip.addEventListener('pointerleave', hideSoon);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && openId) hide(); });
  document.addEventListener('pointerdown', function (e) {
    if (!openId) return;
    if (e.target.closest && (e.target.closest('.hot') || e.target.closest('.tip'))) return;
    hide();
  });
  window.addEventListener('resize', function () { if (openId) hide(); });
}

// ------------------------------------------------------------------ start
function start() {
  const hosts = document.querySelectorAll('[data-scene]');
  const ribbonHosts = document.querySelectorAll('[data-ribbon]');
  const scenes = [], ribbons = [];
  for (let i = 0; i < hosts.length; i++) {
    const interactive = hosts[i].getAttribute('data-scene') === 'interactive';
    const s = buildScene(hosts[i], interactive);
    if (interactive) {
      // the sun becomes a button too (only on the interactive scene)
      const sunHot = el('g', {
        class: 'hot', tabindex: '0', role: 'button', 'data-hot': 'sun',
        'aria-label': 'Sun: day or evening', 'aria-describedby': 'tl-fact-sun',
      });
      const inner = s.sunOuter.firstChild;
      s.sunOuter.insertBefore(sunHot, inner);
      el('path', { d: rectD(1196, 36, 80, 80, 40), class: 'ring' }, sunHot);
      el('path', { d: rectD(1196, 36, 80, 80, 40), class: 'hit' }, sunHot);
      sunHot.appendChild(inner);
    }
    fitView(s);
    if (interactive) setupInteraction(s);
    scenes.push(s);
  }
  for (let i = 0; i < ribbonHosts.length; i++) ribbons.push(buildRibbon(ribbonHosts[i]));

  let visible = true;
  if ('IntersectionObserver' in window && scenes.length) {
    new IntersectionObserver(function (entries) { visible = entries.some(function (e) { return e.isIntersecting; }); })
      .observe(scenes[0].host);
  }
  window.addEventListener('resize', function () {
    scenes.forEach(function (s) { fitView(s); if (reduce.matches) placeStatic(s); });
  });

  // pointer: -1..1 across the window; null = no mouse (yet) -> slow drift
  let ptr = null, lastMove = 0;
  window.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'mouse') return;
    ptr = { x: (e.clientX / window.innerWidth) * 2 - 1, y: (e.clientY / window.innerHeight) * 2 - 1, cx: e.clientX, cy: e.clientY };
    lastMove = performance.now();
    scatterGulls(e.clientX, e.clientY);
    kick();
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', function () { ptr = null; });

  function scatterGulls(cx, cy) {
    if (reduce.matches) return;
    scenes.forEach(function (s) {
      const m = s.svg.getScreenCTM();
      if (!m) return;
      const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
      if (p.y > 200 || p.y < -20) return;
      s.gulls.forEach(function (g) {
        const gx = g.x + g.ox + (g.drift || 0), gy = g.y + g.oy;
        const dx = gx - p.x, dy = gy - p.y, d = Math.hypot(dx, dy);
        if (d < 48 && g.calm <= 0) {
          const k = 1 / Math.max(d, 8);
          g.vx += dx * k * 150 + (dx >= 0 ? 40 : -40);
          g.vy += -120 - Math.abs(dy * k) * 40;
          g.calm = 1.4;
        }
      });
    });
  }

  let tPrev = null, tSum = 0, lastRibbon = 0, raf = 0;
  let cx = 0, cy = 0, sx = 0, sy = 0;
  function frame(now) {
    raf = 0;
    if (reduce.matches) {
      scenes.forEach(placeStatic);
      ribbons.forEach(function (r) { drawRibbon(r, 0.6); });
      return;
    }
    const dt = tPrev === null ? 0 : Math.min(0.05, (now - tPrev) / 1000);
    tPrev = now;
    tSum += dt;
    const t = tSum;

    // parallax target: the mouse, or a slow drift without one (or after a long still pause)
    let tx, ty;
    if (ptr && (finePointer.matches || now - lastMove < 4000)) { tx = ptr.x; ty = ptr.y; }
    else { tx = Math.sin(t * 0.13) * 0.75; ty = Math.sin(t * 0.09 + 1) * 0.4; }
    const ease = Math.min(1, dt * 2.4), slow = Math.min(1, dt * 0.9);
    cx += (tx - cx) * ease; cy += (ty - cy) * ease;
    sx += (tx - sx) * slow; sy += (ty - sy) * slow;

    scenes.forEach(function (s) {
      s.far.setAttribute('transform', 'translate(' + r1(-cx * 5) + ' 0)');
      s.mid.setAttribute('transform', 'translate(' + r1(-cx * 9) + ' 0)');
      s.near.setAttribute('transform', 'translate(' + r1(-cx * 15) + ' 0)');
      s.sunOuter.setAttribute('transform', 'translate(' + r1(sx * 22) + ' ' + r1(sy * 7) + ')');

      // bus: drives, brakes while hovered / focused / its card is open, loops with a pause off screen
      const span = busSpan(s);
      s.busF += ((s.busHold ? 0 : 1) - s.busF) * Math.min(1, dt * (s.busHold ? 5 : 1.4));
      if (s.busP >= span) {
        s.busWait += dt;
        if (s.busWait > 4 && !s.busHold) { s.busP = 0; s.busWait = 0; }
      } else {
        s.busP += 34 * s.busF * dt;
      }
      const bx = placeBus(s, Math.sin(t * 9) * 0.35 * s.busF);
      s.busOut = bx < s.view[0] - 110 || bx > s.view[0] + s.view[2] - 10;
      const dip = s.busHold ? Math.sin(Math.PI * (1 - s.busF)) * 1.4 : 0; // the nose dips while braking
      s.body.setAttribute('transform', dip > 0.02 ? 'rotate(' + dip.toFixed(2) + ' 110 -6)' : '');

      // gulls: glide, scatter from the pointer, glide back (damped spring)
      s.gulls.forEach(function (g, k) {
        g.calm -= dt;
        g.vx += (-5 * g.ox - 3.2 * g.vx) * dt;
        g.vy += (-5 * g.oy - 3.2 * g.vy) * dt;
        g.ox += g.vx * dt; g.oy += g.vy * dt;
        const speed = Math.hypot(g.vx, g.vy);
        g.ph += dt * (2.4 + k * 0.3 + speed / 22);
        g.drift = Math.sin(t * 0.11 + k) * 26 - cx * 3;
        const gx = g.x + g.drift + g.ox;
        g.p.setAttribute('d', gullPath(gx, g.y + Math.sin(t * 0.5 + k * 2) * 3 + g.oy, g.s, Math.sin(g.ph)));
      });
      s.flame.setAttribute('transform', 'translate(318 50) scale(1 ' + (1 + Math.sin(t * 5) * 0.06).toFixed(3) + ') translate(-318 -50)');

      // paper plane now and then (interactive scene only)
      if (s.interactive) {
        if (s.planeT < 0 && t > s.nextPlane) { s.planeT = 0; s.trailPts = []; s.planeG.classList.add('is-flying'); s.lastPt = -1; }
        if (s.planeT >= 0) {
          const dist = s.view[2] + 120, dur = dist / 95;
          s.planeT += dt;
          const u = s.planeT / dur;
          if (u >= 1) {
            s.planeT = -1;
            s.nextPlane = t + 24 + Math.random() * 16;
            s.planeG.classList.remove('is-flying');
          } else {
            const yAt = function (q) { return 18 + 10 * Math.sin(q * Math.PI * 2.2) + 16 * q; };
            const x = s.view[0] - 60 + dist * u, y = yAt(u);
            const ang = Math.atan2(yAt(u + 0.002) - y, dist * 0.002) * 57.3;
            s.plane.setAttribute('transform', 'translate(' + r1(x) + ' ' + r1(y) + ') rotate(' + r1(ang) + ')');
            if (t - s.lastPt > 0.09) {
              s.lastPt = t;
              s.trailPts.push(r1(x - 12) + ' ' + r1(y));
              if (s.trailPts.length > 16) s.trailPts.shift();
              s.trail.setAttribute('d', 'M' + s.trailPts.join('L'));
            }
          }
        }
      }
    });
    if (now - lastRibbon > 33) { lastRibbon = now; ribbons.forEach(function (r) { drawRibbon(r, t); }); }
    if (!document.hidden && (visible || ribbons.length)) raf = requestAnimationFrame(frame);
    else tPrev = null;
  }
  function kick() { if (!raf && !document.hidden) raf = requestAnimationFrame(function (n) { tPrev = null; frame(n); }); }

  scenes.forEach(placeStatic);
  ribbons.forEach(function (r) { drawRibbon(r, 0.6); });
  scenes.forEach(function (s) { s.busP = s.view[2] * 0.22 + 150; });
  document.addEventListener('visibilitychange', kick);
  if (reduce.addEventListener) reduce.addEventListener('change', kick);
  setInterval(function () { if (visible) kick(); }, 1000); // resumes after the scene scrolls back into view
  kick();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
