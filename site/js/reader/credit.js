/* EB.credit — the credit line "Interactive Digital Adaptation by ELENA CARANFIL" on every
 * printed page (the title page carries it in its author card instead, so it has no spot).
 *
 * Data: BOOK.credit = {text, spots: {"<printed page>": {x, y, pill}}} (x, y = centre of the line
 * as 0-1 of the page box; found in white space by tools/credit_spots.py). On every reader view
 * each `.eb-page[data-page=N]` gets one div.eb-credit (z 1, pointer-events none, right after the
 * page image, so hotspot icons and ink stay above it). `pill` spots (no white space: the cover,
 * full-bleed photos) get a translucent white rounded background. Font size follows the page
 * width (1.05 %, min 9 px) and is refreshed on resize.
 * The line always stays on its own page (on a spread the lines of facing pages
 * ran into each other across the gutter): its centre is clamped so the text keeps a 5 % margin
 * from both page edges, and the font shrinks when the text is wider than the page minus margins.
 *
 *   EB.credit.fontSize(pageWidthPx) -> px                                  PURE
 *   EB.credit.fit(x 0-1, textWidthPx, pageWidthPx) -> {x 0-1, scale <= 1}  PURE
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};

  var MARGIN = 0.05;

  function fontSize(pageW) { return Math.max(9, (pageW || 0) * 0.0105); }

  function fit(x, textW, pageW) {
    if (!(pageW > 0) || !(textW > 0)) return { x: x, scale: 1 };
    var room = pageW * (1 - 2 * MARGIN);
    if (textW > room) return { x: 0.5, scale: room / textW };
    var half = textW / 2, lo = pageW * MARGIN + half, hi = pageW * (1 - MARGIN) - half;
    var cx = Math.max(lo, Math.min(hi, x * pageW));
    return { x: cx === x * pageW ? x : cx / pageW, scale: 1 };
  }

  EB.credit = { fontSize: fontSize, fit: fit };
  if (typeof module !== 'undefined') module.exports = EB.credit;
  if (typeof document === 'undefined') return;

  var drawn = [];

  function size(item) {
    var W = item.page.clientWidth, px = fontSize(W), el = item.el;
    el.style.fontSize = px.toFixed(2) + 'px';
    var f = fit(item.x, el.offsetWidth, W);
    if (f.scale < 1) el.style.fontSize = (px * f.scale).toFixed(2) + 'px';
    el.style.left = (f.x * 100) + '%';
  }

  function render(pages) {
    drawn.forEach(function (d) { if (d.el.parentNode) d.el.parentNode.removeChild(d.el); });
    drawn = [];
    var c = root.BOOK && root.BOOK.credit;
    if (!c || !c.text) return;
    (pages || []).forEach(function (n) {
      var page = document.querySelector('.eb-page[data-page="' + n + '"]');
      var s = c.spots && c.spots[n];
      if (!page || !s) return;
      var el = document.createElement('div');
      el.className = 'eb-credit' + (s.pill ? ' is-pill' : '');
      el.textContent = c.text;
      el.setAttribute('aria-hidden', 'true');
      el.style.left = (s.x * 100) + '%';
      el.style.top = (s.y * 100) + '%';
      var img = page.querySelector('img');
      if (img && img.parentNode === page) page.insertBefore(el, img.nextSibling);
      else page.appendChild(el);
      var item = { el: el, page: page, x: s.x };
      size(item);
      drawn.push(item);
    });
  }

  var queued = false;
  function onResize() {
    if (queued) return;
    queued = true;
    root.requestAnimationFrame(function () {
      root.requestAnimationFrame(function () {
        queued = false;
        drawn.forEach(size);
      });
    });
  }

  if (EB.reader && EB.reader.onPageChange) {
    root.addEventListener('resize', onResize);
    EB.reader.onPageChange(render);
  }
})(typeof window !== 'undefined' ? window : globalThis);
