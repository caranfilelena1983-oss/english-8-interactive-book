/* EB.contentsLinks — the printed CONTENTS pages (pp. 3–5) are clickable: a unit heading, a lesson
 * entry (title, page number and its G/V/S rows) or a Progress Test jumps to that page.
 *
 * Data: BOOK.contentsLinks = [{page, rect: [x0, y0, x1, y1] (0–1 of the page box), target, label}]
 * (tools/pdfbook.py find_contents_links, validated against BOOK.toc at build time).
 *
 * Layer: on every reader view each `.eb-page[data-page=N]` that has links gets one
 * div.eb-cl (z 1) inserted right after the page image: transparent buttons over the printed
 * entries, `aria-label` = label, Tab-able, hover/focus tint (css/contents-links.css). Being
 * below the hotspot/glossary layers (z 2) it never covers icons. While a drawing tool is on
 * (class eb-tool-draw on .eb-app) the buttons are inert (CSS pointer-events: none). Click ->
 * EB.reader.goTo(target). Swipes starting on a link still turn the page (the reader suppresses
 * the click after a drag).
 *
 *   EB.contentsLinks.linksForPage(links, page) -> links of that page, top to bottom   PURE
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};

  function linksForPage(links, page) {
    var out = [];
    (links || []).forEach(function (l) {
      if (l && l.page === page && l.rect && l.rect.length === 4) out.push(l);
    });
    out.sort(function (a, b) { return a.rect[1] - b.rect[1] || a.rect[0] - b.rect[0]; });
    return out;
  }

  var api = EB.contentsLinks = { linksForPage: linksForPage };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof document === 'undefined') return;

  /* ======================= DOM ======================= */

  var layers = [];

  function all() { return (root.BOOK && root.BOOK.contentsLinks) || []; }

  function onClick(e) {
    var t = Number(e.currentTarget.getAttribute('data-target'));
    if (EB.reader && EB.reader.goTo && t) EB.reader.goTo(t);
  }

  function render(pages) {
    layers.forEach(function (l) { if (l.parentNode) l.parentNode.removeChild(l); });
    layers = [];
    (pages || []).forEach(function (n) {
      var links = linksForPage(all(), n);
      if (!links.length) return;
      var page = document.querySelector('.eb-page[data-page="' + n + '"]');
      if (!page) return;
      var layer = document.createElement('div');
      layer.className = 'eb-cl';
      links.forEach(function (l) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'eb-cl-link';
        b.setAttribute('aria-label', l.label);
        b.setAttribute('data-target', String(l.target));
        var s = b.style, r = l.rect;
        s.left = (100 * r[0]) + '%';
        s.top = (100 * r[1]) + '%';
        s.width = (100 * (r[2] - r[0])) + '%';
        s.height = (100 * (r[3] - r[1])) + '%';
        b.addEventListener('click', onClick);
        layer.appendChild(b);
      });
      var img = page.querySelector('img');
      page.insertBefore(layer, img ? img.nextSibling : page.firstChild);
      layers.push(layer);
    });
  }

  if (EB.reader && EB.reader.onPageChange) {
    EB.reader.onPageChange(render);
    api.refresh = function () { render(EB.reader.current()); };
  }
})(typeof window !== 'undefined' ? window : globalThis);
