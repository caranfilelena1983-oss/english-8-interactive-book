/* EB.glossary — words printed in the unit colour are tappable; a popover explains them.
 *
 * Data: BOOK.glossary = [{page, rects: [[x0, y0, x1, y1], …], text, ipa, ru, en, color,
 * audio?, lesson}] (rects 0–1 of the page box, one per printed line of the phrase; color is
 * the unit colour "#rrggbb" read from the PDF by tools/build_data.py).
 *
 * Layer: on every reader view each `.eb-page[data-page=N]` gets one div.eb-gl (z 2) inserted
 * right after the page image, holding transparent buttons over the words (dotted underline in
 * the unit colour). Being earlier in the DOM than the hotspot groups (also z 2), the icons stay
 * on top. While a drawing tool is on (class eb-tool-draw on .eb-app) the buttons are inert
 * (CSS pointer-events: none), so ink can be drawn over the words. Swipes starting on a word
 * still turn the page (the reader suppresses the click after a drag).
 *
 * Popover (one at a time, position: fixed, z 35): word, IPA, 🔊 (only when BOOK.audio has the
 * id; plays with EB.player.play), Russian translation, English explanation. ✕, Esc, a tap
 * outside, Tab past its end, scrolling/resizing and page changes close it. Focus moves into it
 * and returns to the word when closed from the keyboard or ✕. textContent only.
 *
 *   EB.glossary.show(index) -> boolean   open the popover for BOOK.glossary[index]
 *   EB.glossary.close()
 *   placePopover(rect, popW, popH, viewW, viewH) -> {left, top, side}   PURE (px, viewport)
 *   tint(hex, alpha), safeColor(hex), wordLabel(entry), showsMeaning(entry)  PURE
 * An entry with hideMeaning: true (its meaning would give away an exercise answer) has no ru/en:
 * the popover shows only the word, IPA and 🔊.
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};

  var MARGIN = 8;   // min distance of the popover from the viewport edge
  var GAP = 8;      // distance between the word and the popover

  /* ======================= pure helpers ======================= */

  // rect: the word's box in viewport px ({left, top, right, bottom}). Below the word by
  // default, above it when there is no room below; clamped inside the viewport.
  function placePopover(rect, popW, popH, viewW, viewH) {
    var cx = (rect.left + rect.right) / 2;
    var left = Math.max(MARGIN, Math.min(cx - popW / 2, viewW - MARGIN - popW));
    var below = rect.bottom + GAP, above = rect.top - GAP - popH;
    var side, top;
    if (below + popH <= viewH - MARGIN) { side = 'below'; top = below; }
    else if (above >= MARGIN) { side = 'above'; top = above; }
    else {
      side = viewH - MARGIN - below >= rect.top - GAP - MARGIN ? 'below' : 'above';
      top = Math.min(side === 'below' ? below : above, viewH - MARGIN - popH);
    }
    return { left: left, top: Math.max(MARGIN, top), side: side };
  }

  function safeColor(c) {
    return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : null;
  }

  function tint(hex, alpha) {
    if (!safeColor(hex)) return null;
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
  }

  function showsMeaning(entry) { return !!entry && !entry.hideMeaning; }

  function wordLabel(entry) {
    return String(entry && entry.text || '') + (showsMeaning(entry) ? ': show translation' : ': show pronunciation');
  }

  var api = EB.glossary = { placePopover: placePopover, tint: tint, safeColor: safeColor,
    wordLabel: wordLabel, showsMeaning: showsMeaning };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof document === 'undefined') return;

  /* ======================= DOM ======================= */

  var layers = [];          // div.eb-gl of the current view
  var pop = null;           // popover elements (built once)
  var openIdx = -1, openBtn = null;

  function entries() { return (root.BOOK && root.BOOK.glossary) || []; }

  function make(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function hasAudio(g) {
    var a = root.BOOK && root.BOOK.audio;
    return !!(g.audio && a && Object.prototype.hasOwnProperty.call(a, g.audio));
  }

  function partsOf(idx) {
    var out = [];
    layers.forEach(function (l) {
      Array.prototype.forEach.call(l.querySelectorAll('[data-gl="' + idx + '"]'), function (b) { out.push(b); });
    });
    return out;
  }

  function markParts(idx, cls, on) {
    partsOf(idx).forEach(function (b) { b.classList.toggle(cls, on); });
  }

  function buildPop() {
    if (pop) return pop;
    var box = make('div', 'eb-gl-pop');
    box.setAttribute('role', 'dialog');
    box.setAttribute('tabindex', '-1');
    box.setAttribute('data-eb-nogesture', '');
    box.hidden = true;
    var head = make('div', 'eb-gl-head');
    var word = make('span', 'eb-gl-word-t');
    var close = make('button', 'eb-gl-close', '✕');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.title = 'Close';
    head.appendChild(word);
    head.appendChild(close);
    var sound = make('div', 'eb-gl-sound');
    var ipa = make('span', 'eb-gl-ipa');
    var play = make('button', 'eb-gl-play', '🔊');
    play.type = 'button';
    sound.appendChild(ipa);
    sound.appendChild(play);
    var ru = make('p', 'eb-gl-ru');
    ru.setAttribute('lang', 'ru');
    var en = make('p', 'eb-gl-en');
    box.appendChild(head);
    box.appendChild(sound);
    box.appendChild(ru);
    box.appendChild(en);
    document.body.appendChild(box);

    close.addEventListener('click', function () { hide(true); });
    play.addEventListener('click', function () {
      var g = entries()[openIdx];
      if (!g || !g.audio) return;
      try {
        if (EB.player && typeof EB.player.play === 'function') EB.player.play(g.audio);
      } catch (e) { /* never throw from a tap */ }
    });
    box.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    box.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var f = Array.prototype.filter.call(box.querySelectorAll('button'), function (b) { return !b.hidden; });
      var first = f[0], last = f[f.length - 1];
      var a = document.activeElement;
      if ((!e.shiftKey && a === last) || (e.shiftKey && (a === first || a === box))) {
        e.preventDefault();
        hide(true);   // continue from the word in the page
      }
    });
    pop = { box: box, word: word, ipa: ipa, play: play, ru: ru, en: en, close: close };
    return pop;
  }

  function hide(restoreFocus) {
    if (openIdx < 0) return;
    var btn = openBtn;
    markParts(openIdx, 'is-active', false);
    partsOf(openIdx).forEach(function (b) { if (b.hasAttribute('aria-expanded')) b.setAttribute('aria-expanded', 'false'); });
    openIdx = -1;
    openBtn = null;
    pop.box.hidden = true;
    if (restoreFocus && btn && btn.isConnected !== false && document.body.contains(btn)) {
      try { btn.focus({ preventScroll: true }); } catch (e) { btn.focus(); }
    }
  }

  function open(idx, anchor) {
    var g = entries()[idx];
    if (!g || !anchor) return false;
    if (openIdx >= 0) hide(false);
    var p = buildPop();
    var color = safeColor(g.color);
    p.word.textContent = g.text || '';
    p.word.style.color = color || '';
    p.ipa.textContent = g.ipa || '';
    p.ipa.hidden = !g.ipa;
    var meaning = showsMeaning(g);
    p.ru.textContent = meaning ? (g.ru || '') : '';
    p.ru.hidden = !meaning || !g.ru;
    p.en.textContent = meaning ? (g.en || '') : '';
    p.en.hidden = !meaning || !g.en;
    p.play.hidden = !hasAudio(g);
    p.play.setAttribute('aria-label', 'Listen: ' + (g.text || ''));
    p.play.title = 'Listen';
    p.box.setAttribute('aria-label', g.text || 'Word');
    if (color) {
      p.box.style.setProperty('--gl-c', color);
      p.box.style.setProperty('--gl-tint', tint(color, 0.12));
    } else {
      p.box.style.removeProperty('--gl-c');
      p.box.style.removeProperty('--gl-tint');
    }

    // Measure hidden, then place next to the tapped part of the word.
    var b = p.box;
    b.style.visibility = 'hidden';
    b.style.left = '0px';
    b.style.top = '0px';
    b.hidden = false;
    var r = anchor.getBoundingClientRect();
    var vw = document.documentElement.clientWidth || root.innerWidth;
    var vh = document.documentElement.clientHeight || root.innerHeight;
    var P = placePopover(r, b.offsetWidth, b.offsetHeight, vw, vh);
    b.style.left = Math.round(P.left) + 'px';
    b.style.top = Math.round(P.top) + 'px';
    b.setAttribute('data-side', P.side);
    b.style.visibility = '';

    openIdx = idx;
    var main = partsOf(idx).filter(function (x) { return x.hasAttribute('aria-expanded'); })[0];
    openBtn = main || anchor;
    markParts(idx, 'is-active', true);
    if (main) main.setAttribute('aria-expanded', 'true');
    try { b.focus({ preventScroll: true }); } catch (e) { b.focus(); }
    return true;
  }

  function onWord(e) {
    var btn = e.currentTarget;
    var idx = Number(btn.getAttribute('data-gl'));
    if (idx === openIdx) { hide(true); return; }
    open(idx, btn);
  }

  function render(pages) {
    hide(false);
    layers.forEach(function (l) { if (l.parentNode) l.parentNode.removeChild(l); });
    layers = [];
    var all = entries();
    (pages || []).forEach(function (n) {
      var page = document.querySelector('.eb-page[data-page="' + n + '"]');
      if (!page) return;
      var layer = null;
      all.forEach(function (g, idx) {
        if (g.page !== n || !g.rects || !g.rects.length) return;
        if (!layer) layer = make('div', 'eb-gl');
        var color = safeColor(g.color);
        g.rects.forEach(function (rc, i) {
          var b = make('button', 'eb-gl-word');
          b.type = 'button';
          b.setAttribute('data-gl', String(idx));
          if (i === 0) {
            b.setAttribute('aria-label', wordLabel(g));
            b.setAttribute('aria-haspopup', 'dialog');
            b.setAttribute('aria-expanded', 'false');
          } else {
            b.tabIndex = -1;                       // later lines of a phrase: same word, one stop
            b.setAttribute('aria-hidden', 'true');
          }
          var s = b.style;
          s.left = (100 * rc[0]) + '%';
          s.top = (100 * rc[1]) + '%';
          s.width = (100 * (rc[2] - rc[0])) + '%';
          s.height = (100 * (rc[3] - rc[1])) + '%';
          if (color) {
            s.setProperty('--gl-c', color);
            s.setProperty('--gl-tint', tint(color, 0.16));
          }
          b.addEventListener('click', onWord);
          b.addEventListener('mouseenter', function () { markParts(idx, 'is-hover', true); });
          b.addEventListener('mouseleave', function () { markParts(idx, 'is-hover', false); });
          layer.appendChild(b);
        });
      });
      if (!layer) return;
      var img = page.querySelector('img');
      page.insertBefore(layer, img ? img.nextSibling : page.firstChild);   // before hotspot icons
      layers.push(layer);
    });
  }

  function show(idx) {
    idx = Number(idx);
    var g = entries()[idx];
    if (!g) return false;
    var part = partsOf(idx)[0];
    if (!part && EB.reader && EB.reader.goTo && EB.reader.goTo(g.page)) part = partsOf(idx)[0];
    return part ? open(idx, part) : false;
  }

  function init() {
    if (!EB.reader || !EB.reader.onPageChange) return;
    EB.reader.onPageChange(render);
    // Close on: Esc (capture, before page-level handlers), taps outside, scroll and resize.
    document.addEventListener('keydown', function (e) {
      if (openIdx < 0 || e.defaultPrevented || (e.key !== 'Escape' && e.key !== 'Esc')) return;
      e.preventDefault();
      hide(true);
    }, true);
    document.addEventListener('pointerdown', function (e) {
      if (openIdx < 0) return;
      var t = e.target;
      if (pop.box.contains(t)) return;
      if (t.closest && t.closest('.eb-gl-word')) return;   // the word's own click toggles/switches
      hide(false);
    }, true);
    var vp = document.getElementById('eb-viewport');
    if (vp) vp.addEventListener('scroll', function () { hide(false); }, { passive: true });
    var lastW = root.innerWidth;   // mobile toolbars change only the height: keep it open then
    root.addEventListener('resize', function () {
      if (root.innerWidth !== lastW) { lastW = root.innerWidth; hide(false); }
    });
  }

  api.show = show;
  api.close = function () { hide(false); };
  api.refresh = function () { render(EB.reader ? EB.reader.current() : []); };
  init();
})(typeof window !== 'undefined' ? window : globalThis);
