/* EB.annotate — drawing tools on the book pages (pen, highlighter, eraser, sticky notes).
 *
 * Data per printed page, stored with EB.store at "ink:<page>":
 *   {strokes: [{tool:'pen'|'highlighter', color, width, points:[[x,y],…]}], notes: [{x, y, text}]}
 * x, y are 0–1 of the page box; width is a fraction of the page WIDTH, so ink is the same
 * at every zoom. The canvas backing store is resized to displayed size × devicePixelRatio.
 *
 * Layers (inside each .eb-page, rebuilt on every view change): canvas.eb-ink (z 1; z 4 and
 * pointer-active while a drawing tool is on, [data-eb-nogesture] so the reader does not
 * swipe/pan) and div.eb-notes (z 5, holds the sticky notes).
 *
 *   normalizePoint(clientX, clientY, box) -> [x, y]            PURE (rounded to 4 decimals,
 *                                                              0.1 px on a 1000 px page)
 *   farEnough(last, pt) -> boolean                             PURE (store a move point?)
 *   canvasPointerDown(tool, drawing, e) -> {claim, start}      PURE: with a drawing tool on, every
 *       pointerdown on the canvas is claimed (preventDefault) — a second finger or a resting palm
 *       must never reach the reader as a swipe — and only a fresh primary press starts a stroke.
 *   strokeHitsPoint(stroke, pt, radius, aspect) -> boolean     PURE (aspect = page h/w)
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};

  var PEN_W = 0.0042, HL_W = 0.03, ERASE_R = 0.016;
  var PENS = [['blue', '#1f3a93'], ['red', '#c0392b'], ['green', '#1e8449']];
  var HL_COLOR = 'rgba(255,230,0,0.35)';

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  function round4(v) { return Math.round(v * 1e4) / 1e4; }
  function normalizePoint(cx, cy, box) {
    return [round4(clamp01((cx - box.left) / (box.width || 1))), round4(clamp01((cy - box.top) / (box.height || 1)))];
  }
  var MOVE_MIN = 0.0015;
  function farEnough(last, pt) {
    return Math.abs(pt[0] - last[0]) + Math.abs(pt[1] - last[1]) > MOVE_MIN;
  }

  function segDist(p, a, b, asp) {
    var px = p[0], py = p[1] * asp, ax = a[0], ay = a[1] * asp, bx = b[0], by = b[1] * asp;
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    var t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    var ex = ax + t * dx - px, ey = ay + t * dy - py;
    return Math.sqrt(ex * ex + ey * ey);
  }

  function strokeHitsPoint(stroke, pt, radius, aspect) {
    var pts = stroke.points || [], asp = aspect || 1, r = radius + (stroke.width || 0) / 2;
    for (var i = 0; i < pts.length; i++) {
      if (segDist(pt, pts[i], pts[i + 1] || pts[i], asp) <= r) return true;
    }
    return false;
  }

  function shouldStartStroke(drawing, e) {
    return !drawing && !(e.pointerType === 'mouse' && e.button !== 0);
  }
  function canvasPointerDown(tool, drawing, e) {
    if (tool === 'pointer') return { claim: false, start: false };
    return { claim: true, start: shouldStartStroke(drawing, e) };
  }
  // The stroke of an in-progress gesture worth saving (null for none / eraser / empty).
  function finishStroke(d) {
    return d && d.stroke && d.stroke.points.length ? d.stroke : null;
  }
  // Saved strokes plus the one being drawn on page n (an eraser gesture has none).
  function strokesToPaint(saved, d, n) {
    var all = saved.slice();
    if (d && d.page === n && d.stroke) all.push(d.stroke);
    return all;
  }
  // .eb-page[data-page] -> ink key: printed pages are numbers ("ink:7"), virtual pages keep their
  // id ("ink:title-a"), so ink works on the title page without touching the printed pages' keys.
  function pageKey(attr) { return /^\d+$/.test(String(attr)) ? Number(attr) : String(attr); }
  function pageName(page) {
    if (typeof page === 'number') return 'Page ' + page;
    var m = /^unit-(\d+)$/.exec(String(page));
    return m ? 'Unit ' + m[1] + ' video page' : 'Title page';
  }
  function targetLabel(base, page) {
    return page == null ? base : base + ' (' + pageName(page).toLowerCase() + ')';
  }

  var api = EB.annotate = { normalizePoint: normalizePoint, strokeHitsPoint: strokeHitsPoint,
    farEnough: farEnough, canvasPointerDown: canvasPointerDown,
    shouldStartStroke: shouldStartStroke, finishStroke: finishStroke, strokesToPaint: strokesToPaint, targetLabel: targetLabel,
    pageKey: pageKey, pageName: pageName };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof document === 'undefined') return;

  /* ---------------- browser part ---------------- */

  var tool = 'pointer', color = PENS[0][1], hidden = false;
  var cache = {}, hist = {}, layers = {};
  var warned = false, lastPage = null, panelOpen = false, drawing = null, raf = 0;
  var el = {};

  function make(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function svg(paths, fill) {
    var s = '<svg viewBox="0 0 24 24" aria-hidden="true"' + (fill ? ' class="eb-fill"' : '') + '>';
    paths.forEach(function (d) { s += '<path d="' + d + '"/>'; });
    return s + '</svg>';
  }
  function store() { return EB.store || { get: function (k, f) { return f; }, set: function () { return false; } }; }

  function ink(n) {
    if (!cache[n]) {
      var v = store().get('ink:' + n, null);
      cache[n] = {
        strokes: v && Array.isArray(v.strokes) ? v.strokes : [],
        notes: v && Array.isArray(v.notes) ? v.notes : []
      };
    }
    return cache[n];
  }
  function persist(n) {
    if (store().set('ink:' + n, ink(n)) === false && !warned) {
      warned = true;
      if (store().saveFailed) store().saveFailed();   // one shared warning for drawings and answers
      else toast("Your drawings can't be saved on this device (storage is full or blocked).");
    }
  }
  function toast(msg) {
    var t = make('div', 'eb-ink-toast', msg);
    t.setAttribute('role', 'status');
    document.body.appendChild(t);
    root.setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 5000);
  }
  function history(n) { return hist[n] || (hist[n] = { undo: [], redo: [] }); }
  function pushHistory(n) {
    var h = history(n);
    h.undo.push(JSON.stringify(ink(n)));
    if (h.undo.length > 100) h.undo.shift();
    h.redo = [];
    updateButtons();
  }
  function restore(n, from, to) {
    var h = history(n);
    if (!h[from].length) return;
    h[to].push(JSON.stringify(ink(n)));
    cache[n] = JSON.parse(h[from].pop());
    persist(n);
    renderNotes(n);
    redraw(n);
    updateButtons();
  }

  /* ---- canvas drawing ---- */
  var L = { H: 0 };   // canvas height for the stroke being painted
  function paint(ctx, s, W) {
    var pts = s.points;
    if (!pts.length) return;
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineWidth = Math.max(1, s.width * W);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0][0] * W, pts[0][1] * L.H);
    if (pts.length === 1) ctx.lineTo(pts[0][0] * W + 0.01, pts[0][1] * L.H);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * W, pts[i][1] * L.H);
    ctx.stroke();
  }
  function redraw(n) {
    var ly = layers[n];
    if (!ly) return;
    var c = ly.canvas, ctx = c.getContext('2d'), W = c.width, all = strokesToPaint(ink(n).strokes, drawing, n);
    ctx.clearRect(0, 0, c.width, c.height);
    L.H = c.height;
    ctx.globalCompositeOperation = 'multiply';
    all.forEach(function (s) { if (s.tool === 'highlighter') paint(ctx, s, W); });
    ctx.globalCompositeOperation = 'source-over';
    all.forEach(function (s) { if (s.tool !== 'highlighter') paint(ctx, s, W); });
  }

  function sync(n) {
    var ly = layers[n];
    if (!ly) return;
    var r = ly.canvas.getBoundingClientRect(), dpr = root.devicePixelRatio || 1;
    var w = Math.min(4096, Math.max(1, Math.round(r.width * dpr)));
    var h = Math.min(4096, Math.max(1, Math.round(r.height * dpr)));
    var fs = Math.max(8, ly.page.offsetWidth * 0.022);
    if (ly.canvas.width !== w || ly.canvas.height !== h) { ly.canvas.width = w; ly.canvas.height = h; redraw(n); }
    if (ly.fs !== fs) { ly.fs = fs; ly.notes.style.fontSize = fs + 'px'; }
  }
  function syncAll() { Object.keys(layers).forEach(function (n) { sync(+n); }); }

  /* ---- pointer handling on the canvas ---- */
  function eraseAt(n, pt) {
    var ly = layers[n], d = ink(n), asp = ly.canvas.height / ly.canvas.width;
    var keep = d.strokes.filter(function (s) { return !strokeHitsPoint(s, pt, ERASE_R, asp); });
    if (keep.length === d.strokes.length) return;
    if (!drawing.snapped) { pushHistory(n); drawing.snapped = true; }
    d.strokes = keep;
    persist(n);
    redraw(n);
  }

  function bindCanvas(n, c) {
    c.addEventListener('pointerdown', function (e) {
      var how = canvasPointerDown(tool, drawing, e);
      if (!how.claim) return;
      e.preventDefault();             // first: the reader skips prevented pointerdowns (no swipe/pan)
      if (!how.start) return;         // second finger / palm / right-click: swallowed
      lastPage = n;
      updateButtons();
      sync(n);
      var pt = normalizePoint(e.clientX, e.clientY, c.getBoundingClientRect());
      if (tool === 'note') { addNote(n, pt); return; }
      try { c.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      drawing = { page: n, id: e.pointerId, snapped: false };
      if (tool === 'eraser') { eraseAt(n, pt); return; }
      drawing.stroke = { tool: tool, color: tool === 'highlighter' ? HL_COLOR : color,
        width: tool === 'highlighter' ? HL_W : PEN_W, points: [pt] };
      redraw(n);
    });
    c.addEventListener('pointermove', function (e) {
      if (!drawing || drawing.id !== e.pointerId || drawing.page !== n) return;
      var evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      var box = c.getBoundingClientRect();
      (evs.length ? evs : [e]).forEach(function (ev) {
        var pt = normalizePoint(ev.clientX, ev.clientY, box);
        if (tool === 'eraser') return eraseAt(n, pt);
        var last = drawing.stroke.points[drawing.stroke.points.length - 1];
        if (farEnough(last, pt)) drawing.stroke.points.push(pt);
      });
      if (tool !== 'eraser' && !raf) raf = root.requestAnimationFrame(function () { raf = 0; redraw(n); });
    });
    function end(e) {
      if (drawing && drawing.id === e.pointerId) finishDrawing();
    }
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('lostpointercapture', end);
  }

  // Save an in-progress stroke and release the lock; safe to call at any time.
  function finishDrawing() {
    var d = drawing;
    drawing = null;
    var s = finishStroke(d);
    if (s) {
      pushHistory(d.page);
      ink(d.page).strokes.push(s);
      persist(d.page);
      redraw(d.page);
    }
  }

  /* ---- sticky notes ---- */
  function addNote(n, pt) {
    pushHistory(n);
    var note = { x: Math.min(pt[0], 0.74), y: Math.min(pt[1], 0.88), text: '' };
    ink(n).notes.push(note);
    persist(n);
    setTool('pointer');
    renderNotes(n);
    var tas = layers[n].notes.querySelectorAll('textarea');
    if (tas.length) tas[tas.length - 1].focus();
  }

  function renderNotes(n) {
    var ly = layers[n];
    if (!ly) return;
    ly.notes.textContent = '';
    ink(n).notes.forEach(function (note) {
      var card = make('div', 'eb-note');
      card.setAttribute('data-eb-nogesture', '');
      card.style.left = note.x * 100 + '%';
      card.style.top = note.y * 100 + '%';
      var head = make('div', 'eb-note-head');
      var del = make('button', 'eb-note-del', '×');
      del.type = 'button';
      del.title = 'Delete note';
      del.setAttribute('aria-label', 'Delete note');
      var ta = make('textarea', 'eb-note-text');
      ta.value = note.text;
      ta.setAttribute('aria-label', 'Note text');
      ta.addEventListener('input', function () { note.text = ta.value; persist(n); });
      del.addEventListener('click', function () {
        pushHistory(n);
        ink(n).notes.splice(ink(n).notes.indexOf(note), 1);
        persist(n);
        renderNotes(n);
      });
      dragNote(n, head, card, note);
      head.appendChild(del);
      card.appendChild(head);
      card.appendChild(ta);
      ly.notes.appendChild(card);
    });
  }

  function dragNote(n, head, card, note) {
    var g = null;
    head.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button') || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      var box = layers[n].notes.getBoundingClientRect();
      g = { id: e.pointerId, box: box, dx: e.clientX - box.left - note.x * box.width,
        dy: e.clientY - box.top - note.y * box.height, snap: JSON.stringify(ink(n)) };
      head.setPointerCapture(e.pointerId);
    });
    head.addEventListener('pointermove', function (e) {
      if (!g || e.pointerId !== g.id) return;
      note.x = Math.max(0, Math.min(0.76, (e.clientX - g.box.left - g.dx) / g.box.width));
      note.y = Math.max(0, Math.min(0.92, (e.clientY - g.box.top - g.dy) / g.box.height));
      card.style.left = note.x * 100 + '%';
      card.style.top = note.y * 100 + '%';
    });
    function end(e) {
      if (!g || e.pointerId !== g.id) return;
      var h = history(n);
      h.undo.push(g.snap);
      h.redo = [];
      g = null;
      persist(n);
      updateButtons();
    }
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
  }

  /* ---- layers per view ---- */
  function buildLayers(pages) {
    finishDrawing();   // canvases are rebuilt: a stroke in progress can no longer get its pointerup
    layers = {};
    var nodes = document.querySelectorAll('.eb-page[data-page]');
    Array.prototype.forEach.call(nodes, function (page) {
      var n = pageKey(page.getAttribute('data-page'));
      if (page.querySelector('.eb-ink')) return;
      var c = make('canvas', 'eb-ink');
      var nt = make('div', 'eb-notes');
      c.setAttribute('data-eb-nogesture', '');
      page.appendChild(c);
      page.appendChild(nt);
      layers[n] = { page: page, canvas: c, notes: nt, fs: 0 };
      bindCanvas(n, c);
      renderNotes(n);
      sync(n);
      redraw(n);
    });
    if (lastPage === null || !layers[lastPage]) lastPage = pages && pages.length ? pages[0] : null;
    updateButtons();
  }

  /* ---- toolbar ---- */
  function setTool(t) {
    finishDrawing();
    tool = t;
    if (t !== 'pointer' && hidden) setHidden(false);
    el.app.classList.toggle('eb-tool-draw', t !== 'pointer');
    el.app.setAttribute('data-eb-tool', t);
    Array.prototype.forEach.call(el.panel.querySelectorAll('[data-tool]'), function (b) {
      var on = b.getAttribute('data-tool') === t && (t !== 'pen' || b.getAttribute('data-color') === color);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function setHidden(h) {
    hidden = h;
    el.app.classList.toggle('eb-ink-hidden', h);
    store().set('inkHidden', h);
    var b = el.panel.querySelector('[data-cmd="hide"]');
    b.setAttribute('aria-pressed', h ? 'true' : 'false');
    b.title = h ? 'Show notes' : 'Hide notes';
    b.setAttribute('aria-label', b.title);
  }
  function updateButtons() {
    if (!el.panel) return;
    var h = history(lastPage);
    el.panel.querySelector('[data-cmd="undo"]').disabled = !h.undo.length;
    el.panel.querySelector('[data-cmd="redo"]').disabled = !h.redo.length;
    el.target.textContent = lastPage == null ? '' : pageName(lastPage);
    [['undo', 'Undo'], ['redo', 'Redo'], ['clear', 'Delete all on this page']].forEach(function (c) {
      var b = el.panel.querySelector('[data-cmd="' + c[0] + '"]'), t = targetLabel(c[1], lastPage);
      b.title = t;
      b.setAttribute('aria-label', t);
    });
  }
  function command(cmd) {
    var n = lastPage;
    if (cmd === 'hide') return setHidden(!hidden);
    if (n === null) return;
    if (cmd === 'undo') restore(n, 'undo', 'redo');
    else if (cmd === 'redo') restore(n, 'redo', 'undo');
    else if (cmd === 'clear') {
      var d = ink(n);
      if ((d.strokes.length || d.notes.length) && root.confirm('Delete all drawings and notes on page ' + n + '?')) {
        pushHistory(n);
        cache[n] = { strokes: [], notes: [] };
        persist(n);
        renderNotes(n);
        redraw(n);
      }
    }
  }

  function tbtn(attrs, title, icon, extra) {
    var b = make('button', 'eb-tool' + (extra ? ' ' + extra : ''));
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = icon;
    Object.keys(attrs).forEach(function (k) { b.setAttribute(k, attrs[k]); });
    return b;
  }

  function buildPanel() {
    var p = make('div', 'eb-tools');
    p.id = 'eb-tools';
    p.hidden = true;
    p.setAttribute('role', 'toolbar');
    p.setAttribute('aria-label', 'Drawing tools');
    p.appendChild(tbtn({ 'data-tool': 'pointer' }, 'Pointer (turn pages)', svg(['M6 3.5l11 8.2-5 .9 3 5.9-2.4 1.2-3-5.9-3.6 3.6z'])));
    PENS.forEach(function (c) {
      var b = tbtn({ 'data-tool': 'pen', 'data-color': c[1] }, 'Pen (' + c[0] + ')', svg(['M15.5 4.5l4 4L8.5 19.5H4.5v-4z']), 'eb-pen');
      b.style.color = c[1];
      p.appendChild(b);
    });
    p.appendChild(tbtn({ 'data-tool': 'highlighter' }, 'Highlighter', svg(['M14 4l6 6-8 8-3 .5-3.5 2 1-3.5L6 14z', 'M4 21h6']), 'eb-hl'));
    p.appendChild(tbtn({ 'data-tool': 'eraser' }, 'Eraser (removes whole strokes)', svg(['M8 20h11M5 15l9-9a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L11 20H8z', 'M9 11l5 5'])));
    p.appendChild(tbtn({ 'data-tool': 'note' }, 'Sticky note', svg(['M5 4.5h14v10l-5 5H5z', 'M14 19.5v-5h5'])));
    p.appendChild(make('hr', 'eb-tools-sep'));
    p.appendChild(tbtn({ 'data-cmd': 'undo' }, 'Undo', svg(['M9 14 4.5 9.5 9 5', 'M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3'])));
    p.appendChild(tbtn({ 'data-cmd': 'redo' }, 'Redo', svg(['M15 14l4.5-4.5L15 5', 'M19.5 9.5H10a5.5 5.5 0 0 0 0 11h3'])));
    p.appendChild(tbtn({ 'data-cmd': 'hide' }, 'Hide notes', svg(['M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z', 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z'])));
    p.appendChild(tbtn({ 'data-cmd': 'clear' }, 'Delete all on this page', svg(['M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13M10.5 11v6M13.5 11v6'])));
    el.target = make('div', 'eb-tools-page');
    el.target.setAttribute('aria-live', 'polite');
    p.appendChild(el.target);
    p.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || b.disabled) return;
      if (b.hasAttribute('data-tool')) {
        if (b.getAttribute('data-color')) color = b.getAttribute('data-color');
        setTool(b.getAttribute('data-tool'));
      } else command(b.getAttribute('data-cmd'));
    });
    return p;
  }

  function togglePanel(open) {
    panelOpen = open == null ? !panelOpen : open;
    el.panel.hidden = !panelOpen;
    el.fab.setAttribute('aria-pressed', panelOpen ? 'true' : 'false');
    el.fab.setAttribute('aria-expanded', panelOpen ? 'true' : 'false');
    if (!panelOpen) setTool('pointer');
  }

  function init() {
    el.fab = document.getElementById('eb-annotate');
    el.app = document.getElementById('eb-app');
    if (!el.fab || !el.app || !EB.reader || !EB.reader.onPageChange) return;
    el.panel = buildPanel();
    el.fab.parentNode.insertBefore(el.panel, el.fab);
    el.fab.setAttribute('aria-controls', 'eb-tools');
    el.fab.addEventListener('click', function () { togglePanel(); });
    setTool('pointer');
    setHidden(store().get('inkHidden', false) === true);
    EB.reader.onPageChange(buildLayers);
    // zoom is a CSS transform: no event fires, so compare displayed size now and then
    root.setInterval(function () { if (!document.hidden) syncAll(); }, 250);
    root.addEventListener('resize', syncAll);
  }
  init();
})(typeof window !== 'undefined' ? window : globalThis);
