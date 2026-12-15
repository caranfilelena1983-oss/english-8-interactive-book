/* EB.hotspots — small icon capsules attached to exercise numbers (✋ activity, 🔑 answers key,
 * 🔊 audio).
 *
 * Reads BOOK.hotspots [{page, x, y, icons, activity?, audio?, label?, size?, pointer?, choices?,
 * lesson}] (x = left edge of the exercise number, y = its vertical centre, both 0–1 of the page)
 * and BOOK.tabs {page: [[x0, y0, x1, y1], …]} (printed section tabs, 0–1). On every reader view
 * each hotspot becomes ONE capsule `.eb-hs` inside its `.eb-page[data-page=N]`: a rounded pill
 * whose segments are the icon buttons (hairline dividers, no gaps), with a small nub pointing at
 * the number's line so it reads as belonging to that item.
 *
 * Sizes ("small, attached to the item"):
 *   - thickness T = 3.2 % of the page width, at least 14 css px (floors only bite on phone-size
 *     pages, so laptop and board show the same layout); a hotspot's own `size` (fraction of the
 *     page width, floor 10 px) is for tight spots such as the Pronunciation Challenge box (mouse only);
 *   - on touch (pointer: coarse) each segment is at least 24 px long and gets an invisible hit
 *     extension to 24 px across the capsule (WCAG 2.5.8) — the visual stays small;
 *   - the capsule's right edge sits 0.7 % (at least 3 px) left of x; horizontal (centred on y) when it
 *     fits in the margin, else one vertical capsule whose FIRST icon is level with y (it hangs down
 *     along the exercise); clamped inside the page.
 * Then a per-page pass (layoutPage) keeps capsules apart: sorted by y, each is pushed down below
 * the ones above it (then up again from the bottom edge if needed), and moved just off a printed
 * section tab when that keeps it level with its number (tabs are a preference, never a reason to
 * leave the number).
 *
 * `pointer: "fine"|"coarse"` shows a hotspot only for that kind of pointer. `choices` turns the
 * audio icon into a small chooser popover: [{label, options: [{label, audio}]}] (the touch
 * version of the per-word UK/US pronunciation icons, whose rows are too close for 24 px targets).
 * `label`: accessible name / tooltip of a single-icon hotspot, or of the capsule otherwise.
 *
 * Everything is placed in % of the page box, so zoom (a CSS transform) keeps it aligned; on
 * window resize the px floors are re-evaluated. The capsule glows softly once the first time a
 * page is shown in this session (not under reduced motion).
 *
 * Clicks: activity -> EB.activities.open(id); answers -> EB.answersPanel.show(id, button)
 * (toggles closed if already showing it); audio -> EB.player.play(id), or the chooser.
 * The capsule carries [data-eb-nogesture] so taps never start the reader's swipe/pan.
 *
 *   EB.hotspots.layout(h, n, W, H, {coarse}) -> {left, top, width, height, stacked, size, pad,
 *                                                 nub, hit:{left, top, width, height}}  PURE, % out
 *   EB.hotspots.layoutPage(items[{h, n}], W, H, tabs, {coarse}) -> layout[]             PURE
 *   EB.hotspots.kinds(h, activity) -> icon kinds shown                                   PURE
 *   EB.hotspots.shows(h, coarse) -> boolean                                              PURE
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};

  // px floors only bite below ~440 px pages (phones), so a laptop spread and a classroom board
  // show exactly the same layout in % of the page (icons "slide" otherwise).
  var T_FRAC = 0.032, T_MIN = 14;   // capsule thickness / page width, css px floor
  var SMALL_MIN = 10;               // floor when the hotspot sets its own size (mouse only)
  var HIT = 24;                     // touch target (css px)
  var EDGE_FRAC = 0.007, EDGE_MIN = 3;   // gap to the number (room for the 3 px nub)
  var GAP_FRAC = 0.004, GAP_MIN = 1.5;
  var TOAST_MS = 2200;

  var ICONS = {
    activity: {
      label: 'Open activity',
      paths: [
        'M9.5 15.5V5a1.5 1.5 0 0 1 3 0v6',
        'M12.5 10.5v-1a1.5 1.5 0 0 1 3 0V11',
        'M15.5 11a1.5 1.5 0 0 1 3 0v3.8c0 3.4-2.5 5.9-5.9 5.9h-.8c-1.9 0-3.3-.8-4.4-2.2l-3-3.9a1.45 1.45 0 0 1 2.2-1.9l2.4 2.3'
      ]
    },
    answers: {   // a key: round bow with a hole, shaft, two bits
      label: 'Show answers',
      paths: ['M8 9.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z', 'M7.4 14h.01', 'M11.2 10.8 19.5 2.5', 'm16.5 5.5 2.5 2.5', 'm14 8 2 2']
    },
    audio: {
      label: 'Play audio',
      paths: ['M4 9.5h3.2L11.5 6v12l-4.3-3.5H4z', 'M15 9.2a4 4 0 0 1 0 5.6', 'M17.6 6.6a7.6 7.6 0 0 1 0 10.8']
    }
  };

  /* ======================= pure layout ======================= */

  // px geometry of one capsule (visual box l,t,w,h; hit extension padX/padY on each side).
  function geom(h, n, W, H, opts) {
    W = W > 0 ? W : 600; H = H > 0 ? H : W * 1.3;
    n = Math.max(1, n | 0);
    var coarse = !!(opts && opts.coarse);
    var own = Number(h && h.size);
    var T = own > 0 ? Math.max(SMALL_MIN, own * W) : Math.max(T_MIN, T_FRAC * W);
    var seg = coarse ? Math.max(HIT, T) : T;
    var pad = coarse ? Math.max(0, (HIT - T) / 2) : 0;
    var edge = Math.max(EDGE_MIN, EDGE_FRAC * W);
    var ax = Math.max(0, Math.min(1, Number(h && h.x) || 0)) * W;
    var ay = Math.max(0, Math.min(1, Number(h && h.y) || 0)) * H;
    var run = n * seg;
    var room = ax - 2 * edge;                     // margin between page edge and number
    var stacked = n > 1 && run > room;
    var w = stacked ? T : run, hh = stacked ? run : T;
    var padX = stacked ? pad : 0, padY = stacked ? 0 : pad;
    var l = Math.max(Math.max(1, padX), ax - edge - w);
    // a vertical capsule hangs from its number: the first icon is level with the number line
    var t = Math.max(padY, Math.min(H - hh - padY, ay - (stacked ? seg : hh) / 2));
    return { W: W, H: H, l: l, t: t, w: w, h: hh, padX: padX, padY: padY, stacked: stacked,
      seg: seg, T: T, ay: ay, n: n };
  }

  function toPct(g) {
    var W = g.W, H = g.H;
    var nub = g.h > 0 ? 100 * Math.max(0, Math.min(1, (g.ay - g.t) / g.h)) : 50;
    return {
      left: 100 * g.l / W, top: 100 * g.t / H, width: 100 * g.w / W, height: 100 * g.h / H,
      stacked: g.stacked, size: 100 * g.seg / (g.stacked ? g.h : g.w),
      pad: 100 * (g.stacked ? g.padX : g.padY) / g.T, nub: nub,
      hit: { left: 100 * (g.l - g.padX) / W, top: 100 * (g.t - g.padY) / H,
        width: 100 * (g.w + 2 * g.padX) / W, height: 100 * (g.h + 2 * g.padY) / H }
    };
  }

  // h: {x, y, size?} 0–1; n: icon count; W, H: page box in px. Returns % of the page box.
  function layout(h, n, W, H, opts) { return toPct(geom(h, n, W, H, opts)); }

  function hitBox(g) { return { l: g.l - g.padX, r: g.l + g.w + g.padX, t: g.t - g.padY, b: g.t + g.h + g.padY }; }
  function overlapX(a, b) { return a.l < b.r && b.l < a.r; }
  function overlapY(a, b, gap) { return a.t < b.b + gap && b.t < a.b + gap; }

  // All capsules of one page: no two hit areas overlap, prefer not to cover section tabs.
  function layoutPage(items, W, H, tabs, opts) {
    var gs = (items || []).map(function (it) { return geom(it.h, it.n, W, H, opts); });
    if (!gs.length) return [];
    W = gs[0].W; H = gs[0].H;
    var gap = Math.max(GAP_MIN, GAP_FRAC * W);
    var rects = (tabs || []).map(function (r) { return { l: r[0] * W, t: r[1] * H, r: r[2] * W, b: r[3] * H }; });
    var order = gs.map(function (g, i) { return i; })
      .sort(function (a, b) { return (gs[a].t - gs[b].t) || (a - b); });
    var placed = [];

    function clash(g, t) {   // first placed capsule the hit box would touch at top t
      var save = g.t; g.t = t;
      var me = hitBox(g), hitp = null;
      for (var k = 0; k < placed.length && !hitp; k++) {
        var o = hitBox(placed[k]);
        if (overlapX(me, o) && overlapY(me, o, gap)) hitp = o;
      }
      g.t = save;
      return hitp;
    }
    function tabAt(g, t) {
      var save = g.t; g.t = t;
      var me = hitBox(g), hitp = null;
      rects.forEach(function (r) { if (!hitp && overlapX(me, r) && overlapY(me, r, 0)) hitp = r; });
      g.t = save;
      return hitp;
    }
    function beside(g, t) {   // still level with its number (within half a thickness)
      return t <= g.ay + g.T / 2 && t + g.h >= g.ay - g.T / 2 && t - g.padY >= 0 && t + g.h + g.padY <= H;
    }
    function pushDown(g, t) {   // lowest-effort top at or below t clear of the capsules above
      for (var guard = 0, c; guard < 50 && (c = clash(g, t)); guard++) t = c.b + gap + g.padY;
      return t;
    }

    order.forEach(function (i) {
      var g = gs[i];
      var t = pushDown(g, g.t);
      var tab = tabAt(g, t);
      if (tab) {
        var cands = [];
        var down = pushDown(g, tab.b + gap + g.padY);
        if (beside(g, down) && !tabAt(g, down)) cands.push(down);
        var up = tab.t - gap - g.padY - g.h;
        if (beside(g, up) && !clash(g, up) && !tabAt(g, up)) cands.push(up);
        cands.sort(function (a, b) { return Math.abs(a - t) - Math.abs(b - t); });
        if (cands.length) t = cands[0];
      }
      g.t = Math.max(g.padY, Math.min(H - g.h - g.padY, t));
      placed.push(g);
    });
    // Bottom edge: walk back up so a capsule clamped at the page bottom never overlaps.
    for (var k = order.length - 1; k > 0; k--) {
      for (var j = k - 1; j >= 0; j--) {
        var lo = gs[order[k]], up = gs[order[j]], a = hitBox(up), b = hitBox(lo);
        if (overlapX(a, b) && overlapY(a, b, gap)) up.t = Math.max(up.padY, b.t - gap - up.h - up.padY);
      }
    }
    return gs.map(toPct);
  }

  function kinds(h, activity) {
    return ((h && h.icons) || []).filter(function (k) {
      if (!ICONS[k]) return false;
      if (k === 'activity') return !!(h.activity && activity && activity.interactive !== false);
      if (k === 'audio') return !!h.audio || !!(h.choices && h.choices.length);
      return true;   // answers: the panel explains when nothing is available
    });
  }

  function shows(h, coarse) {
    var p = h && h.pointer;
    return !p || p === (coarse ? 'coarse' : 'fine');
  }

  var api = { layout: layout, layoutPage: layoutPage, kinds: kinds, shows: shows };
  EB.hotspots = api;
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof document === 'undefined') return;

  /* ======================= DOM ======================= */

  var seen = {};            // printed page -> true once its icons have glowed this session
  var drawn = [];           // [{group, hotspot, page, kinds}] for the current view
  var toastEl = null, toastTimer = null;
  var chooser = null;       // {box, btn} while a choices popover is open
  var activityIndex = null;

  function reducedMotion() {
    return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function coarse() {
    return !!(root.matchMedia && root.matchMedia('(pointer: coarse)').matches);
  }

  function findActivity(id) {
    if (!activityIndex) {
      activityIndex = {};
      var lessons = (root.BOOK && root.BOOK.lessons) || {};
      Object.keys(lessons).forEach(function (k) {
        ((lessons[k] && lessons[k].activities) || []).forEach(function (a) { if (a && a.id) activityIndex[a.id] = a; });
      });
    }
    return activityIndex[id] || null;
  }

  function svgIcon(paths) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    paths.forEach(function (d) {
      var p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    });
    return svg;
  }

  function toast(text) {
    var host = document.getElementById('eb-stage') || document.body;
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'eb-toast';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      host.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('is-on'); }, TOAST_MS);
  }

  /* ---- choices popover (touch pronunciation) ---- */

  function closeChooser(refocus) {
    if (!chooser) return;
    var c = chooser;
    chooser = null;
    if (c.box.parentNode) c.box.parentNode.removeChild(c.box);
    c.btn.setAttribute('aria-expanded', 'false');
    if (refocus && document.contains(c.btn)) c.btn.focus();
  }

  function openChooser(h, btn) {
    if (chooser && chooser.btn === btn) { closeChooser(true); return; }
    closeChooser(false);
    var box = document.createElement('div');
    box.className = 'eb-hs-choose';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', String(h.label || 'Listen'));
    box.setAttribute('data-eb-nogesture', '');
    box.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    h.choices.forEach(function (c) {
      var row = document.createElement('div');
      row.className = 'eb-hs-choose-row';
      var word = document.createElement('span');
      word.className = 'eb-hs-choose-word';
      word.textContent = String(c.label || '');
      row.appendChild(word);
      (c.options || []).forEach(function (o) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'eb-hs-choose-btn';
        b.textContent = String(o.label || '');
        b.setAttribute('aria-label', String(o.label || '') + ' pronunciation: ' + String(c.label || ''));
        b.appendChild(svgIcon(ICONS.audio.paths));
        b.addEventListener('click', function () {
          if (EB.player && typeof EB.player.playWord === 'function') EB.player.playWord(o.audio);
          else toast('Audio coming soon');
        });
        row.appendChild(b);
      });
      box.appendChild(row);
    });
    document.body.appendChild(box);
    var r = btn.getBoundingClientRect();
    var vw = document.documentElement.clientWidth || root.innerWidth;
    var vh = document.documentElement.clientHeight || root.innerHeight;
    var bw = box.offsetWidth, bh = box.offsetHeight;
    var left = Math.max(8, Math.min(vw - bw - 8, r.right - bw));
    var top = r.bottom + 6 + bh <= vh - 8 ? r.bottom + 6 : Math.max(8, r.top - 6 - bh);
    box.style.left = Math.round(left) + 'px';
    box.style.top = Math.round(top) + 'px';
    btn.setAttribute('aria-expanded', 'true');
    chooser = { box: box, btn: btn };
    var first = box.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }

  function onIcon(kind, h, btn) {
    if (kind === 'activity') {
      if (EB.activities && EB.activities.open) {
        try { btn.focus({ preventScroll: true }); } catch (e) { /* ignore */ }   // Safari: clicks don't focus
        EB.activities.open(h.activity);
      }
    } else if (kind === 'answers') {
      var P = EB.answersPanel;
      if (!P) return;
      if (P.isOpen() && P.current() === h.activity) P.close();
      else P.show(h.activity, btn);
    } else if (kind === 'audio') {
      if (h.choices && h.choices.length) openChooser(h, btn);
      else if (EB.player && typeof EB.player.play === 'function') EB.player.play(h.audio);
      else toast('Audio coming soon');
    }
  }

  function place(items) {
    var byPage = [];
    items.forEach(function (d) {
      var p = null;
      for (var i = 0; i < byPage.length; i++) if (byPage[i].page === d.page) p = byPage[i];
      if (!p) byPage.push(p = { page: d.page, list: [] });
      p.list.push(d);
    });
    var opts = { coarse: coarse() };
    byPage.forEach(function (p) {
      var n = p.page.getAttribute('data-page');
      var tabs = (root.BOOK && root.BOOK.tabs && root.BOOK.tabs[n]) || [];
      var out = layoutPage(p.list.map(function (d) { return { h: d.hotspot, n: d.kinds.length }; }),
        p.page.offsetWidth, p.page.offsetHeight, tabs, opts);
      p.list.forEach(function (d, i) {
        var L = out[i], gs = d.group.style;
        gs.left = L.left + '%';
        gs.top = L.top + '%';
        gs.width = L.width + '%';
        gs.height = L.height + '%';
        gs.setProperty('--eb-nub', L.nub + '%');
        gs.setProperty('--eb-hit', L.stacked ? '0 -' + L.pad + '%' : '-' + L.pad + '% 0');
        d.group.classList.toggle('is-stacked', L.stacked);
        // no connector nub in tight spots or in the right margin (nothing to point at there)
        d.group.classList.toggle('no-nub', Number(d.hotspot.size) > 0 || Number(d.hotspot.x) >= 0.9);
        Array.prototype.forEach.call(d.group.children, function (b) {
          b.style.width = L.stacked ? '100%' : L.size + '%';
          b.style.height = L.stacked ? L.size + '%' : '100%';
        });
      });
    });
  }

  function render(pages) {
    closeChooser(false);
    drawn.forEach(function (d) { if (d.group.parentNode) d.group.parentNode.removeChild(d.group); });
    drawn = [];
    var all = (root.BOOK && root.BOOK.hotspots) || [];
    var pulse = !reducedMotion();
    var isCoarse = coarse();
    (pages || []).forEach(function (n) {
      var page = document.querySelector('.eb-page[data-page="' + n + '"]');
      if (!page) return;
      var first = !seen[n];
      seen[n] = true;
      all.forEach(function (h) {
        if (h.page !== n || !shows(h, isCoarse)) return;
        var act = h.activity ? findActivity(h.activity) : null;
        var ks = kinds(h, act);
        if (!ks.length) return;
        var group = document.createElement('div');
        group.className = 'eb-hs' + (first && pulse ? ' is-pulse' : '');
        group.setAttribute('role', 'group');
        group.setAttribute('data-eb-nogesture', '');
        var single = h.label && ks.length === 1;
        if (h.label && !single) group.setAttribute('aria-label', String(h.label));
        else if (act && (act.exLabel || act.ex != null)) group.setAttribute('aria-label', 'Exercise ' + (act.exLabel || act.ex));
        group.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
        ks.forEach(function (kind) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'eb-hs-btn eb-hs-' + kind;
          var name = single ? String(h.label) : ICONS[kind].label;
          b.setAttribute('aria-label', name);
          b.title = name;
          if (kind === 'answers') {
            b.setAttribute('aria-controls', 'eb-ans');
            b.setAttribute('data-activity', h.activity || '');
            var P = EB.answersPanel;
            b.setAttribute('aria-expanded', P && P.isOpen() && P.current() === h.activity ? 'true' : 'false');
          } else if (kind === 'audio' && h.choices && h.choices.length) {
            b.setAttribute('aria-haspopup', 'dialog');
            b.setAttribute('aria-expanded', 'false');
          }
          b.appendChild(svgIcon(ICONS[kind].paths));
          b.addEventListener('click', function () { onIcon(kind, h, b); });
          group.appendChild(b);
        });
        page.appendChild(group);
        drawn.push({ group: group, hotspot: h, page: page, kinds: ks });
      });
    });
    place(drawn);
  }

  var resizeQueued = false;
  function onResize() {
    if (resizeQueued) return;
    resizeQueued = true;
    closeChooser(false);
    // The reader re-lays out pages in its own rAF (registered earlier); measure after it.
    root.requestAnimationFrame(function () {
      root.requestAnimationFrame(function () {
        resizeQueued = false;
        place(drawn.filter(function (d) { return d.page.isConnected !== false; }));
      });
    });
  }

  function init() {
    if (!EB.reader || !EB.reader.onPageChange) return;
    var bound = false;
    EB.reader.onPageChange(function (pages) {
      if (!bound) {
        bound = true;
        root.addEventListener('resize', onResize);
        document.addEventListener('pointerdown', function (e) {
          if (chooser && !chooser.box.contains(e.target) && !chooser.btn.contains(e.target)) closeChooser(false);
        }, true);
        document.addEventListener('keydown', function (e) {
          if (chooser && (e.key === 'Escape' || e.key === 'Esc') && !e.defaultPrevented) {
            e.preventDefault();
            closeChooser(true);
          }
        }, true);
        // Re-render when the primary pointer changes (e.g. touch emulation, tablet mode).
        var mq = root.matchMedia && root.matchMedia('(pointer: coarse)');
        if (mq) {
          var re = function () { render(EB.reader.current()); };
          if (mq.addEventListener) mq.addEventListener('change', re); else if (mq.addListener) mq.addListener(re);
        }
      }
      render(pages);
    });
  }

  api.refresh = function () { render(EB.reader ? EB.reader.current() : []); };
  api.closeChooser = function () { closeChooser(false); };
  init();
})(typeof window !== 'undefined' ? window : globalThis);
