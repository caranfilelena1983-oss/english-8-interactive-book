/* EB.reader — page viewer for the e-book.
 *
 * Public API (window.EB.reader):
 *   goTo(page) -> boolean          jump (recorded for Back) to a printed page number or a virtual
 *                                  page id ("title-a"); false if the page does not exist
 *   current() -> key[]             pages visible now, left to right: printed page numbers, plus the
 *                                  id string of a virtual page (the title page) when one is shown
 *   onPageChange(fn) -> off()      fn(pages) after each new view; called at once if already shown
 *   next(), prev(), back(), setZoom(z), getZoom()
 *
 * Page list (js/reader/pages.js): the printed pages plus the virtual HTML pages registered in
 * EB.extraPages before this file runs (titlepage.js: "title-a", "title-b" after the cover;
 * unitvideo.js: "unit-N" before the first page of unit N, listed inside that unit in the drawer).
 * Printed page numbers never shift. A virtual page's render(container, {still}) appends one root;
 * layout() sets that root's font-size to 1 % of the page width (content sized in em scales with
 * the page); page-turn copies are rendered with {still: true}.
 *
 * Each visible page is a container `.eb-page[data-page="N"]` (N = key; `.is-virtual` for HTML
 * pages) whose box is exactly the page image (position: relative). Children positioned with % coordinates stay on the
 * page; zoom scales the whole spread with a CSS transform, so children scale too.
 * Containers are rebuilt on every view change (listeners re-draw), kept on resize/zoom.
 * A child that needs its own pointer gestures (ink) should preventDefault() its
 * pointerdown or carry [data-eb-nogesture]; the reader then skips swipe/pan for it.
 * While a drawing tool is on (#eb-app.eb-tool-draw) a swipe never turns the page.
 *
 * Gestures on the viewport (touch-action: none, so the browser never steals them):
 *   one finger / mouse: horizontal swipe flips pages (at 100 %), drag pans when zoomed;
 *   two fingers: pinch zooms the reader itself (1–3×, follows the fingers smoothly and snaps to
 *   the 25 % steps of the zoom buttons on release) — native page pinch-zoom would also scale
 *   the bars and fight the swipe, so it stays off.
 */
(function () {
  'use strict';

  var EB = window.EB = window.EB || {};
  var BOOK = window.BOOK || { pages: [], toc: [] };

  var STORE_KEY = 'eb8:reader';
  var SPREAD_MIN_WIDTH = 900;
  var ZOOM_MIN = 1, ZOOM_MAX = 3, ZOOM_STEP = 0.25;
  var FLIP_MS = 450;
  var SWIPE_PX = 50;
  var HISTORY_MAX = 50;

  /* ---- persistence: one guarded helper, to be swapped for EB.store (Task 4) ---- */
  var storage = {
    get: function () {
      try {
        var v = JSON.parse(window.localStorage.getItem(STORE_KEY) || 'null');
        return v && typeof v === 'object' ? v : {};
      } catch (e) { return {}; }
    },
    set: function (v) {
      try { window.localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch (e) { /* storage unavailable */ }
    }
  };

  /* ---- book data: printed pages + virtual pages (built on first use, after titlepage.js) ---- */
  var M = null;
  function model() {
    if (!M) M = EB.pageModel.create(BOOK.pages || [], EB.extraPages || []);
    return M;
  }

  var state = {
    anchor: null,     // page the user is "on" (first page of the view)
    spread: true,     // user preference: two-page spread when wide enough
    dbl: false,       // spread actually in use for the current view
    view: [],         // printed pages shown
    zoom: 1,
    history: [],     // first pages of views left by a jump (for Back)
    pending: null    // goTo() requested before init
  };
  var listeners = [];
  var rendered = false;
  var el = {};
  var flipLayer = null;
  var drawerOpen = false;
  var tocLinks = [];

  /* ---------------- helpers ---------------- */

  function $(id) { return document.getElementById(id); }

  function make(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function clampPage(n) { return model().resolve(n); }

  function wantDouble() {
    return state.spread && window.innerWidth >= SPREAD_MIN_WIDTH;
  }

  // Spreads (pages.js): cover alone, the front matter in pairs ([title-a | title-b], then p1),
  // then even left / odd right.
  function viewFor(n, dbl) { return model().viewFor(n, dbl); }

  function sameView(a, b) { return model().same(a, b); }

  function pageLabel(view) { return model().label(view); }

  /* ---------------- rendering ---------------- */

  function buildPage(n, side) {
    var p = model().get(n);
    var div = make('div', 'eb-page' + (side ? ' is-' + side : '') + (p.virtual ? ' is-virtual' : ''));
    div.setAttribute('data-page', String(n));
    if (p.virtual) {
      p.virtual.render(div, {});
      return div;
    }
    var img = make('img');
    img.src = p.img;
    img.alt = n === 0 ? 'Cover' : 'Page ' + n;
    img.draggable = false;
    img.decoding = 'async';
    div.appendChild(img);
    return div;
  }

  // A virtual page's root: 1em = 1 % of the page width.
  function sizeVirtual(root, w) {
    if (root) root.style.fontSize = (w / 100).toFixed(3) + 'px';
  }

  // Fit the view into the viewport, then apply zoom as a transform.
  function layout() {
    var vp = el.viewport;
    var vw = vp.clientWidth, vh = vp.clientHeight;
    var m = vw < 600 ? 6 : 18;
    var availW = Math.max(40, vw - 2 * m), availH = Math.max(40, vh - 2 * m);
    var aspects = state.view.map(function (n) { var p = model().get(n); return p.w / p.h; });
    var sum = aspects.reduce(function (a, b) { return a + b; }, 0) || 1;
    var h = Math.floor(Math.min(availH, availW / sum));
    var total = 0;
    var pages = el.spread.children;
    aspects.forEach(function (a, i) {
      var w = Math.floor(a * h);
      total += w;
      pages[i].style.width = w + 'px';
      pages[i].style.height = h + 'px';
      if (model().get(state.view[i]).virtual) sizeVirtual(pages[i].firstElementChild, w);
    });
    var z = state.zoom;
    el.spread.style.width = total + 'px';
    el.spread.style.height = h + 'px';
    el.spread.style.transform = z === 1 ? '' : 'scale(' + z + ')';
    el.zoomer.style.width = Math.round(total * z) + 'px';
    el.zoomer.style.height = Math.round(h * z) + 'px';
    vp.classList.toggle('is-zoomed', z > 1);
  }

  function show(n, opts) {
    opts = opts || {};
    var dbl = wantDouble();
    var view = viewFor(n, dbl);
    state.anchor = n;
    if (!opts.force && dbl === state.dbl && sameView(view, state.view)) return;

    var oldView = state.view;
    if (opts.push && oldView.length) {
      state.history.push(oldView[0]);
      if (state.history.length > HISTORY_MAX) state.history.shift();
    }
    finishFlip();
    var animate = opts.animate !== false && oldView.length > 0 && dbl === state.dbl &&
      !reducedMotion() && typeof el.spread.animate === 'function';
    var dir = model().index(view[0]) > model().index(oldView[0]) ? 1 : -1;

    state.view = view;
    state.dbl = dbl;
    el.spread.textContent = '';
    el.spread.classList.toggle('is-double', view.length === 2);
    view.forEach(function (p, i) {
      el.spread.appendChild(buildPage(p, view.length === 2 ? (i ? 'right' : 'left') : 'solo'));
    });
    layout();
    if (animate) flip(oldView, view, dir);

    var saved = storage.get();
    saved.page = view[0];
    saved.spread = state.spread;
    storage.set(saved);
    updateUI();
    preloadAround();
    rendered = true;
    listeners.slice().forEach(callListener);
  }

  function callListener(fn) {
    try { fn(state.view.slice()); } catch (e) { if (window.console) console.error(e); }
  }

  function preloadAround() {
    model().neighbours(state.view, 2).forEach(function (p) {
      var i = new Image(); i.src = model().get(p).img;
    });
  }

  /* ---------------- page-turn animation ---------------- */

  // What a page looks like, for the page-turn layer: the image, or a still copy of an HTML page
  // (w = its width in px, for the em sizing).
  function imgOf(n, w) {
    var p = model().get(n);
    if (p.virtual) {
      var box = make('div', 'eb-flip-virtual');
      sizeVirtual(p.virtual.render(box, { still: true }), w);
      return box;
    }
    var i = make('img');
    i.src = p.img;
    i.alt = '';
    return i;
  }

  function finishFlip() {
    if (flipLayer && flipLayer.parentNode) flipLayer.parentNode.removeChild(flipLayer);
    flipLayer = null;
  }

  function face(n, cls, w) {
    var f = make('div', 'eb-leaf-face ' + cls);
    if (n != null) f.appendChild(imgOf(n, w));
    f.appendChild(make('div', 'eb-leaf-shade'));
    return f;
  }

  // Outgoing page turns over the spine; the new view is already rendered beneath.
  function flip(oldView, newView, dir) {
    var pages = el.spread.children;
    var spreadW = parseFloat(el.spread.style.width);
    var layer = make('div', 'eb-flip');
    var leaf = make('div', 'eb-leaf');
    var front, back = null, to, origin, frames;
    var book = oldView.length === 2 && newView.length === 2;

    if (book) {
      var half = parseFloat(pages[0].style.width);
      var under = make('div', 'eb-flip-piece');
      under.style.width = half + 'px';
      if (dir > 0) {
        under.style.left = '0';
        under.appendChild(imgOf(oldView[0], half));   // old left stays until the leaf lands
        leaf.style.left = half + 'px';
        front = oldView[1]; back = newView[0]; origin = 'left center'; to = -180;
      } else {
        under.style.left = half + 'px';
        under.appendChild(imgOf(oldView[1], half));
        leaf.style.left = '0';
        front = oldView[0]; back = newView[1]; origin = 'right center'; to = 180;
      }
      leaf.style.width = half + 'px';
      layer.appendChild(under);
    } else {
      // Single page (or a lone cover): the outgoing page swings away edge-on.
      var src = dir > 0 ? oldView[oldView.length - 1] : oldView[0];
      var h = parseFloat(el.spread.style.height);
      var sp = model().get(src);
      var w = Math.round(h * sp.w / sp.h);
      leaf.style.width = w + 'px';
      leaf.style.left = Math.round((spreadW - w) / 2) + 'px';
      front = src; origin = dir > 0 ? 'left center' : 'right center'; to = dir > 0 ? -90 : 90;
    }

    leaf.style.transformOrigin = origin;
    var leafW = parseFloat(leaf.style.width);
    var frontFace = face(front, 'eb-leaf-front', leafW);
    leaf.appendChild(frontFace);
    var backFace = null;
    if (back != null) { backFace = face(back, 'eb-leaf-back', leafW); leaf.appendChild(backFace); }
    layer.appendChild(leaf);
    el.spread.appendChild(layer);
    flipLayer = layer;

    var timing = { duration: FLIP_MS, easing: book ? 'cubic-bezier(.45,.05,.35,1)' : 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' };
    frames = [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(' + to + 'deg)' }];
    var anim = leaf.animate(frames, timing);
    frontFace.lastChild.animate([{ opacity: 0 }, { opacity: book ? 0.9 : 1 }], timing);
    if (backFace) backFace.lastChild.animate([{ opacity: 0.9 }, { opacity: 0 }], timing);
    anim.onfinish = function () { if (flipLayer === layer) finishFlip(); };
  }

  /* ---------------- navigation ---------------- */

  function next() {
    var k = state.view.length ? model().after(state.view) : null;
    if (k != null) show(k);
  }

  function prev() {
    var k = state.view.length ? model().before(state.view) : null;
    if (k != null) show(k);
  }

  function back() {
    var k = model().backTarget(state.history, state.view, state.dbl);
    if (k != null) show(k);
    else updateUI();
  }

  function goTo(n) {
    var p = clampPage(n);
    if (p == null) return false;
    if (!rendered) { state.pending = p; return true; }
    show(p, { push: true });
    return true;
  }

  /* ---------------- zoom & pan ---------------- */

  function setZoom(z, free) {
    z = Number(z);
    if (!free) z = Math.round(z / ZOOM_STEP) * ZOOM_STEP;   // pinch passes free = true
    z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
    if (!isFinite(z) || z === state.zoom || !rendered) { updateUI(); return; }
    var vp = el.viewport, zm = el.zoomer;
    var fx = (vp.scrollLeft + vp.clientWidth / 2 - zm.offsetLeft) / zm.offsetWidth;
    var fy = (vp.scrollTop + vp.clientHeight / 2 - zm.offsetTop) / zm.offsetHeight;
    state.zoom = z;
    layout();
    vp.scrollLeft = fx * zm.offsetWidth + zm.offsetLeft - vp.clientWidth / 2;
    vp.scrollTop = fy * zm.offsetHeight + zm.offsetTop - vp.clientHeight / 2;
    updateUI();
  }

  // A pen/highlighter/eraser/note tool is on (annotate.js sets .eb-tool-draw on #eb-app): a stray
  // finger or palm next to the page must not flip it; the Pointer tool turns pages.
  function drawToolOn() {
    var app = document.getElementById('eb-app');
    return !!(app && app.classList.contains('eb-tool-draw'));
  }

  function bindGestures() {
    var vp = el.viewport;
    var g = null, suppressClick = false;
    var touches = {}, pinch = null;   // touch pointers on the viewport; {d0, z0} while pinching

    function touchList() { return Object.keys(touches).map(function (k) { return touches[k]; }); }
    function spread() { var t = touchList(); return Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y) || 1; }

    vp.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch' && !e.defaultPrevented) {
        touches[e.pointerId] = { x: e.clientX, y: e.clientY };
        if (touchList().length === 2) {      // second finger: pinch instead of swipe/pan
          pinch = { d0: spread(), z0: state.zoom };
          g = null;
          vp.classList.remove('is-panning');
          return;
        }
      }
      if (pinch) return;
      if (e.defaultPrevented || (e.pointerType === 'mouse' && e.button !== 0)) return;
      var t = e.target;
      if (t.closest && t.closest('input, textarea, select, [contenteditable="true"], [data-eb-nogesture]')) return;
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, sl: vp.scrollLeft, st: vp.scrollTop,
        pan: state.zoom > 1, moved: false };
    });

    vp.addEventListener('pointermove', function (e) {
      if (touches[e.pointerId]) touches[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (pinch) {
        if (touches[e.pointerId] && touchList().length >= 2) setZoom(pinch.z0 * spread() / pinch.d0, true);
        return;
      }
      if (!g || e.pointerId !== g.id) return;
      var dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.moved && Math.abs(dx) + Math.abs(dy) > 6) {
        g.moved = true;
        try { vp.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        if (g.pan) vp.classList.add('is-panning');
      }
      if (g.moved && g.pan) {
        vp.scrollLeft = g.sl - dx;
        vp.scrollTop = g.st - dy;
      }
    });

    function end(e, cancelled) {
      if (touches[e.pointerId]) {
        delete touches[e.pointerId];
        if (pinch) {
          if (touchList().length < 2) {
            pinch = null;
            suppressClick = true;
            setTimeout(function () { suppressClick = false; }, 0);
            setZoom(state.zoom);             // snap to the zoom buttons' steps
          }
          return;
        }
      }
      if (!g || e.pointerId !== g.id) return;
      var dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (g.moved) {
        suppressClick = true;
        setTimeout(function () { suppressClick = false; }, 0);
        if (!cancelled && !g.pan && !drawToolOn() && Math.abs(dx) > SWIPE_PX && Math.abs(dx) > 1.5 * Math.abs(dy)) {
          if (dx < 0) next(); else prev();
        }
      }
      vp.classList.remove('is-panning');
      g = null;
    }
    vp.addEventListener('pointerup', function (e) { end(e, false); });
    vp.addEventListener('pointercancel', function (e) { end(e, true); });
    // A drag must not also click a hotspot underneath.
    vp.addEventListener('click', function (e) {
      if (suppressClick) { e.stopPropagation(); e.preventDefault(); suppressClick = false; }
    }, true);
  }

  /* ---------------- contents drawer ---------------- */

  var SMALL_WORDS = ' a an and as at but by for from in nor of on or the to with ';
  var ACRONYMS = ' CNN USA UK TV BBC ';
  var TITLE_FIXES = { FORFACEBOOK: 'FOR FACEBOOK', SCHOOLNEWSPAPER: 'SCHOOL NEWSPAPER' };  // PDF bookmark glitches

  function titleCase(s) {
    s = s.replace(/[A-Z]+/g, function (w) { return TITLE_FIXES[w] || w; });
    var i = 0;
    return s.split(/(\s+)/).map(function (w) {
      if (!w || /^\s+$/.test(w)) return w;
      var first = i++ === 0;
      if (ACRONYMS.indexOf(' ' + w.replace(/[^A-Za-z]/g, '') + ' ') >= 0) return w;
      var lower = w.toLowerCase();
      if (!first && SMALL_WORDS.indexOf(' ' + lower + ' ') >= 0) return lower;
      return lower.replace(/(^|[-(“"])([a-z])/g, function (m, p, c) { return p + c.toUpperCase(); });
    }).join('');
  }

  function tocTitle(item) {
    var t = String(item.title || '').trim(), m;
    if ((m = /^UNIT\s+(\d+)$/i.exec(t))) return 'Unit ' + m[1];
    if ((m = /^UNIT\s+\d+\.\s*Lesson\s+(\d+)\.\s*(.+)$/i.exec(t))) return 'Lesson ' + m[1] + ' · ' + titleCase(m[2]);
    if (/PROGRESS\s+TEST\s*$/i.test(t)) return 'Progress Test';
    return titleCase(t);
  }

  function tocLink(title, page, cls) {
    var li = make('li');
    var b = make('button', 'eb-toc-link' + (cls ? ' ' + cls : ''));
    b.type = 'button';
    b.setAttribute('data-page', String(page));
    b.appendChild(make('span', 'eb-toc-name', title));
    b.appendChild(make('span', 'eb-toc-pg', typeof page === 'number' ? String(page) : ''));
    li.appendChild(b);
    tocLinks.push({ page: page, btn: b });
    return li;
  }

  function buildToc() {
    var nav = el.toc, toc = BOOK.toc || [];
    var top = make('ol');
    if (model().has(0)) top.appendChild(tocLink('Cover', 0));
    var seenLabel = {}, grouped = {};
    model().order.forEach(function (k) {   // virtual pages: one entry per label ("Title page")
      var d = model().get(k).virtual;
      if (!d) return;
      if (d.group != null) { (grouped[d.group] = grouped[d.group] || []).push(d); return; }   // listed in its unit
      if (!seenLabel[d.label]) { seenLabel[d.label] = 1; top.appendChild(tocLink(d.label, k)); }
    });
    nav.appendChild(top);
    var extras = make('ol'), group = null;
    toc.forEach(function (item, idx) {
      if (item.level === 1 && /^UNIT\s+\d+$/i.test(item.title)) {
        var end = model().lastPrinted;
        for (var j = idx + 1; j < toc.length; j++) if (toc[j].level === 1) { end = toc[j].page - 1; break; }
        var d = make('details', 'eb-toc-unit');
        d.setAttribute('data-start', item.page);
        d.setAttribute('data-end', end);
        var s = make('summary');
        s.appendChild(make('span', '', tocTitle(item)));
        s.appendChild(make('span', 'eb-toc-range', 'pp. ' + item.page + '–' + end));
        d.appendChild(s);
        group = make('ol');
        (grouped[item.page] || []).forEach(function (v) {     // the unit's video page comes first
          group.appendChild(tocLink(v.tocTitle || v.label, v.id, 'is-video'));
        });
        d.appendChild(group);
        nav.appendChild(d);
      } else if (item.level === 2 && group) {
        group.appendChild(tocLink(tocTitle(item), item.page));
      } else {
        group = null;
        extras.appendChild(tocLink(tocTitle(item), item.page));
      }
    });
    if (extras.children.length) {
      nav.appendChild(make('h3', 'eb-toc-heading', 'Reference'));
      nav.appendChild(extras);
    }
    tocLinks.sort(function (a, b) { return model().index(a.page) - model().index(b.page); });
    nav.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.eb-toc-link');
      if (!b) return;
      closeDrawer(false);
      goTo(b.getAttribute('data-page'));
    });
  }

  function markTocCurrent() {
    var p = state.view[0], at = model().index(p), cur = null;
    tocLinks.forEach(function (l) {
      if (model().index(l.page) <= at) cur = l;
      l.btn.removeAttribute('aria-current');
    });
    if (cur) cur.btn.setAttribute('aria-current', 'true');
    var v = model().get(p) && model().get(p).virtual;
    if (v && v.group != null) p = v.group;        // a unit's video page belongs to that unit
    Array.prototype.forEach.call(el.toc.querySelectorAll('.eb-toc-unit'), function (d) {
      var inside = typeof p === 'number' && p >= +d.getAttribute('data-start') && p <= +d.getAttribute('data-end');
      d.classList.toggle('is-current', inside);
      if (inside) d.open = true;
    });
    return cur;
  }

  function openDrawer() {
    drawerOpen = true;
    el.drawer.classList.add('is-open');
    el.scrim.classList.add('is-open');
    el.contents.setAttribute('aria-expanded', 'true');
    var cur = markTocCurrent();
    var target = cur ? cur.btn : el.drawerClose;
    target.focus();
    if (cur && cur.btn.scrollIntoView) cur.btn.scrollIntoView({ block: 'center' });
  }

  function closeDrawer(restoreFocus) {
    if (!drawerOpen) return;
    drawerOpen = false;
    el.drawer.classList.remove('is-open');
    el.scrim.classList.remove('is-open');
    el.contents.setAttribute('aria-expanded', 'false');
    if (restoreFocus !== false) el.contents.focus();
  }

  function trapFocus(e) {
    var f = Array.prototype.filter.call(
      el.drawer.querySelectorAll('button, summary, [href], input'),
      function (x) { return x.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
  }

  /* ---------------- chrome (bars) ---------------- */

  function updateUI() {
    if (!el.viewport) return;
    var v = state.view;
    el.pageinfo.textContent = pageLabel(v);
    el.prev.disabled = !v.length || model().before(v) == null;
    el.next.disabled = !v.length || model().after(v) == null;
    el.back.disabled = !state.history.length;
    el.single.setAttribute('aria-pressed', String(!state.spread));
    el.double.setAttribute('aria-pressed', String(state.spread));
    el.zoomOut.disabled = state.zoom <= ZOOM_MIN;
    el.zoomIn.disabled = state.zoom >= ZOOM_MAX;
    el.zoomValue.textContent = Math.round(state.zoom * 100) + '%';
    if (drawerOpen) markTocCurrent();
  }

  function setSpread(on) {
    if (state.spread === on) return;
    state.spread = on;
    show(state.view[0], { animate: false, force: true });
  }

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function toggleFullscreen() {
    var d = document.documentElement;
    try {
      var r;
      if (fullscreenElement()) r = (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else r = (d.requestFullscreen || d.webkitRequestFullscreen).call(d);
      if (r && r.catch) r.catch(function () { /* refused */ });
    } catch (e) { /* not allowed */ }
  }

  function syncFullscreen() {
    var on = !!fullscreenElement();
    el.fullscreen.classList.toggle('is-active', on);
    el.fullscreen.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
    el.fullscreen.title = on ? 'Exit full screen' : 'Full screen';
  }

  function submitGoto(e) {
    e.preventDefault();
    var input = el.gotoInput;
    var raw = input.value.trim();
    if (/^\d+$/.test(raw) && goTo(Number(raw))) {
      input.value = '';
      input.removeAttribute('aria-invalid');
      input.blur();
      return;
    }
    input.setAttribute('aria-invalid', 'true');
    input.title = 'Enter a page from ' + model().firstPrinted + ' to ' + model().lastPrinted;
    setTimeout(function () { input.removeAttribute('aria-invalid'); input.title = 'Go to page'; }, 1200);
  }

  function onKey(e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (drawerOpen) {
      if (e.key === 'Escape') { closeDrawer(); e.preventDefault(); }
      else if (e.key === 'Tab') trapFocus(e);
      return;
    }
    if (document.body.classList.contains('eb-modal-open')) return;
    var t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { next(); e.preventDefault(); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { prev(); e.preventDefault(); }
  }

  var resizeQueued = false;
  function onResize() {
    if (resizeQueued || !rendered) return;
    resizeQueued = true;
    window.requestAnimationFrame(function () {
      resizeQueued = false;
      if (wantDouble() !== state.dbl) show(state.anchor, { animate: false, force: true });
      else layout();
    });
  }

  /* ---------------- init ---------------- */

  function init() {
    el = {
      viewport: $('eb-viewport'), zoomer: $('eb-zoomer'), spread: $('eb-spread'),
      prev: $('eb-prev'), next: $('eb-next'), back: $('eb-back'), contents: $('eb-contents'),
      pageinfo: $('eb-pageinfo'), single: $('eb-single'), double: $('eb-double'),
      zoomIn: $('eb-zoom-in'), zoomOut: $('eb-zoom-out'), zoomValue: $('eb-zoom-value'),
      fullscreen: $('eb-fullscreen'), goto: $('eb-goto'), gotoInput: $('eb-goto-input'),
      drawer: $('eb-drawer'), drawerClose: $('eb-drawer-close'), scrim: $('eb-scrim'), toc: $('eb-toc')
    };
    if (!el.viewport || !el.spread || !model().order.length) return;

    var saved = storage.get();
    state.spread = saved.spread !== false;
    var start = state.pending != null ? state.pending : clampPage(saved.page);
    if (start == null) start = model().order[0];

    buildToc();
    bindGestures();
    el.prev.addEventListener('click', prev);
    el.next.addEventListener('click', next);
    el.back.addEventListener('click', back);
    el.contents.addEventListener('click', function () { if (drawerOpen) closeDrawer(); else openDrawer(); });
    el.drawerClose.addEventListener('click', function () { closeDrawer(); });
    el.scrim.addEventListener('click', function () { closeDrawer(); });
    el.single.addEventListener('click', function () { setSpread(false); });
    el.double.addEventListener('click', function () { setSpread(true); });
    el.zoomIn.addEventListener('click', function () { setZoom(state.zoom + ZOOM_STEP); });
    el.zoomOut.addEventListener('click', function () { setZoom(state.zoom - ZOOM_STEP); });
    el.goto.addEventListener('submit', submitGoto);
    var d = document.documentElement;
    if (d.requestFullscreen || d.webkitRequestFullscreen) {
      el.fullscreen.addEventListener('click', toggleFullscreen);
      document.addEventListener('fullscreenchange', syncFullscreen);
      document.addEventListener('webkitfullscreenchange', syncFullscreen);
    } else {
      el.fullscreen.hidden = true;
    }
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);

    show(start, { animate: false, force: true });
  }

  EB.reader = {
    goTo: goTo,
    current: function () { return state.view.slice(); },
    onPageChange: function (fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.push(fn);
      if (rendered) callListener(fn);
      return function off() {
        var i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      };
    },
    next: next,
    prev: prev,
    back: back,
    setZoom: setZoom,
    getZoom: function () { return state.zoom; },
    titleCase: titleCase
  };

  // Initialise after every classic script has run, so later modules can subscribe first.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
