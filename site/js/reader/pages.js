/* EB.pageModel — the reader's page list: the printed pages plus "virtual" HTML pages (the title
 * page) inserted between them. PURE (no DOM); reader.js builds one model at start.
 *
 *   EB.pageModel.create(pages, extras) -> model
 *     pages:  BOOK.pages [{n, img, w, h}]  (printed page numbers; 0 = cover)
 *     extras: [{id, after, w, h, label, ...}]  virtual pages; `id` is a non-numeric string,
 *             `after` the key it follows (a printed number or an earlier extra's id; unknown ->
 *             first). Extra fields stay on the descriptor (model.get(id).virtual).
 *
 * Keys: a printed page is its number, a virtual page its id string. Printed numbers never shift,
 * so go-to-page, contents links, bookmarks, ink, hotspots and glossary keep their page numbers;
 * a `.eb-page[data-page]` holds the key either way.
 *
 * Spreads: the cover alone; the front matter (virtual pages and p. 1, in order) in pairs from the
 * start — [title-a | title-b], [1] with two title pages, [title | 1] with one; from p. 2 on, even
 * left / odd right as before. A virtual page inside the book never moves a printed page to the
 * other side: before an even page it is shown alone — [4 | 5], [extra], [6 | 7]; before an odd
 * page it takes the left side next to it and the even page before stands alone — [24],
 * [extra | 25], [26 | 27]. A descriptor with `solo: true` (a unit's video page) is always shown
 * alone, like a sheet of its own: [24], [video], [25], [26 | 27].
 *
 *   model.order                 keys in reading order
 *   model.get(key)              {key, w, h, img, virtual} | null
 *   model.index(key)            position in order (-1 if absent)
 *   model.resolve(x)            printed number (also "12", 11.6) or virtual id -> key | null
 *   model.viewFor(key, dbl)     keys shown together
 *   model.after(view) / before(view)   key next to the view | null
 *   model.printed(view)         the printed numbers in a view
 *   model.label(view)           "Cover", "Title page", "p. 7", "pp. 6–7", "Title page · p. 1"
 *   model.backTarget(history, view, dbl)   pops history entries already on screen; key | null
 *   model.neighbours(view, k)   up to k printed pages on each side (preloading)
 *   model.firstPrinted / lastPrinted
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};

  function isPrinted(k) { return typeof k === 'number'; }
  function validId(id) { return typeof id === 'string' && id !== '' && !/^\d+$/.test(id); }

  function create(pages, extras) {
    var byKey = {}, order = [], firstPrinted = Infinity, lastPrinted = -Infinity;
    (pages || []).slice().sort(function (a, b) { return a.n - b.n; }).forEach(function (p) {
      if (byKey[p.n]) return;
      byKey[p.n] = { key: p.n, w: p.w, h: p.h, img: p.img, virtual: null };
      order.push(p.n);
      if (p.n < firstPrinted) firstPrinted = p.n;
      if (p.n > lastPrinted) lastPrinted = p.n;
    });
    (extras || []).forEach(function (d) {
      if (!d || !validId(d.id) || byKey[d.id]) return;
      byKey[d.id] = { key: d.id, w: d.w, h: d.h, img: null, virtual: d };
      var at = order.indexOf(d.after);
      order.splice(at + 1, 0, d.id);
    });

    var pos = {};
    order.forEach(function (k, i) { pos[k] = i; });

    // Spreads for the two-page layout.
    var spreads = [], spreadOf = {}, front = [];
    function push(s) { spreads.push(s); }
    function flushFront() {
      for (var i = 0; i < front.length; i += 2) push(front.slice(i, i + 2));
      front = [];
    }
    order.forEach(function (k) {
      if (k === 0) { flushFront(); push([0]); return; }
      if (!isPrinted(k) && byKey[k].virtual.solo) { flushFront(); push([k]); return; }   // always a sheet of its own
      if (!isPrinted(k) || k < 2) { front.push(k); return; }
      var lead = front.length ? front[front.length - 1] : null;   // virtual page right before k
      flushFront();
      var last = spreads[spreads.length - 1];
      // an odd page joins the even page before it, or a lone virtual page put right before it
      if (k % 2 === 1 && last && last.length === 1 && (last[0] === k - 1 || last[0] === lead)) last.push(k);
      else push([k]);
    });
    flushFront();
    spreads.forEach(function (s, i) { s.forEach(function (k) { spreadOf[k] = i; }); });

    function has(k) {
      return (isPrinted(k) || validId(k)) && Object.prototype.hasOwnProperty.call(byKey, k) && pos[k] !== undefined;
    }
    function index(k) { return has(k) ? pos[k] : -1; }
    function get(k) { return has(k) ? byKey[k] : null; }

    function resolve(x) {
      if (typeof x === 'string' && !/^\s*\d+(\.\d+)?\s*$/.test(x)) return has(x) && !isPrinted(x) ? x : null;
      if (x === null || x === undefined || x === '') return null;
      var n = Math.round(Number(x));
      return isFinite(n) && has(n) ? n : null;
    }

    function viewFor(k, dbl) {
      if (!has(k)) return [];
      if (!dbl) return [k];
      return spreads[spreadOf[k]].slice();
    }

    function after(view) {
      var i = index(view[view.length - 1]);
      return i >= 0 && i + 1 < order.length ? order[i + 1] : null;
    }
    function before(view) {
      var i = index(view[0]);
      return i > 0 ? order[i - 1] : null;
    }

    function printed(view) { return (view || []).filter(isPrinted); }

    function label(view) {
      if (!view || !view.length) return '';
      if (view.length === 1 && view[0] === 0) return 'Cover';
      var parts = [], nums = printed(view);
      view.forEach(function (k) {
        var d = byKey[k] && byKey[k].virtual;
        if (d && parts.indexOf(d.label) < 0) parts.push(d.label);
      });
      if (nums.length > 1) parts.push('pp. ' + nums[0] + '–' + nums[nums.length - 1]);
      else if (nums.length === 1) parts.push(nums[0] === 0 ? 'Cover' : 'p. ' + nums[0]);
      return parts.join(' · ');
    }

    function same(a, b) {
      return a.length === b.length && a.every(function (p, i) { return p === b[i]; });
    }

    function backTarget(history, view, dbl) {
      while (history.length) {
        var k = history.pop();
        if (has(k) && !same(viewFor(k, dbl), view)) return k;
      }
      return null;
    }

    function neighbours(view, k) {
      var out = [], i, n;
      for (i = index(view[0]) - 1, n = 0; i >= 0 && n < k; i--) if (isPrinted(order[i])) { out.unshift(order[i]); n++; }
      for (i = index(view[view.length - 1]) + 1, n = 0; i > 0 && i < order.length && n < k; i++) if (isPrinted(order[i])) { out.push(order[i]); n++; }
      return out;
    }

    return {
      order: order, get: get, has: has, index: index, resolve: resolve, viewFor: viewFor,
      after: after, before: before, printed: printed, label: label, backTarget: backTarget,
      neighbours: neighbours, same: same,
      firstPrinted: firstPrinted, lastPrinted: lastPrinted
    };
  }

  EB.pageModel = { create: create, isPrinted: isPrinted };
  if (typeof module !== 'undefined') module.exports = EB.pageModel;
})(typeof window !== 'undefined' ? window : globalThis);
