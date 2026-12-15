/* Activity type "match" — connect each left item to a right item with a line (Cambridge style).
 * Activity: { left: [...], right: [...], answers: [...] }  answers[i] = index into right for left[i];
 *   right may hold extra items; answers are distinct. Optional "leftLabel" / "rightLabel" (column
 *   heads); "numbering": "letters" labels the left column a, b…; the right column is always a, b, c….
 * Unit = left item.  State: { links: (number|null)[] }  right index per left item.
 * Linking: drag from an item (or its dot) of one column to an item of the other — pointer events,
 * works with mouse, pen and touch — or tap one item, then an item of the other column (Enter /
 * Space with the keyboard). A right item takes one line: linking it again moves the line. Tapping a
 * linked item with nothing selected picks its line up (the link is removed, the item is selected);
 * dragging a linked item and dropping it on nothing removes its line.
 * Lines are SVG curves drawn in layout coordinates (offsetLeft/Top, so a CSS transform on the window
 * does not shift them), redrawn on resize, zoom, font load and any item size change.
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  EB.activityTypes = EB.activityTypes || {};
  var K = EB.typeKit;
  var DRAG_PX = 6;
  var LETTERS = 'abcdefghijklmnopqrstuvwxyz';
  var SVGNS = 'http://www.w3.org/2000/svg';

  function lefts(a) { return a && Array.isArray(a.left) ? a.left : []; }
  function rights(a) { return a && Array.isArray(a.right) ? a.right : []; }
  function answers(a) { return a && Array.isArray(a.answers) ? a.answers : []; }
  function letter(j) { return j < LETTERS.length ? LETTERS.charAt(j) : String(j + 1); }

  function links(activity, state) {
    return K.list(state, 'links', lefts(activity).length, null).map(function (v) {
      return typeof v === 'number' && isFinite(v) ? v : null;
    });
  }

  // New state with left l linked to right r; any other left holding r lets go of it.
  function link(activity, state, l, r) {
    var L = links(activity, state);
    for (var k = 0; k < L.length; k++) if (L[k] === r) L[k] = null;
    if (l >= 0 && l < L.length) L[l] = r;
    return { links: L };
  }

  function unlink(activity, state, l) {
    var L = links(activity, state);
    if (l >= 0 && l < L.length) L[l] = null;
    return { links: L };
  }

  var T = {
    scorable: true,
    link: link,
    unlink: unlink,

    initialState: function (activity) { return { links: links(activity, {}) }; },

    score: function (activity, state) {
      var L = links(activity, state), ans = answers(activity);
      return lefts(activity).map(function (w, i) { return L[i] !== null && L[i] === ans[i]; });
    },

    reveal: function (activity, state, i) {
      var want = answers(activity)[i];
      if (typeof want !== 'number' || i < 0 || i >= lefts(activity).length) return { links: links(activity, state) };
      return link(activity, state, i, want);
    },

    clearWrong: function (activity, state, results) {
      var L = links(activity, state);
      for (var i = 0; i < L.length; i++) if (!(results && results[i])) L[i] = null;
      return { links: L };
    },

    render: function (el, activity, state, onChange, view) {
      var results = view && view.results;
      var L = links(activity, state);
      var sel = null;            // { side: 'L' | 'R', i } chosen by a tap, waiting for the other side
      var drag = null;           // { id, side, i, src, x, y, moved, before }
      var swallowClick = false;
      var dead = false;
      var raf = 0;

      var leftItems = lefts(activity).map(function (w, i) { return makeItem('L', i, K.label(activity, i) + '.', w); });
      var rightItems = rights(activity).map(function (w, j) { return makeItem('R', j, letter(j) + ')', w); });

      var lines = svgEl('svg', { 'class': 'eb-match-lines', 'aria-hidden': 'true', focusable: 'false' });
      var live = svgEl('svg', { 'class': 'eb-match-live', 'aria-hidden': 'true', focusable: 'false' });
      var livePath = svgEl('path', {});
      live.appendChild(livePath);
      live.style.display = 'none';

      var leftCol = K.h('ol', { 'class': 'eb-match-col eb-match-left', 'aria-label': activity.leftLabel || 'Items' },
        leftItems.map(function (it) { return K.h('li', {}, [it.btn]); }));
      var rightCol = K.h('ol', { 'class': 'eb-match-col eb-match-right', 'aria-label': activity.rightLabel || 'Matches' },
        rightItems.map(function (it) { return K.h('li', {}, [it.btn]); }));
      var cols = K.h('div', { 'class': 'eb-match-cols' }, [lines, leftCol, rightCol, live]);
      var box = K.h('div', { 'class': 'eb-match' + (results ? ' is-readonly' : ''), 'data-eb-nogesture': true });
      if (activity.leftLabel || activity.rightLabel) {
        box.appendChild(K.h('div', { 'class': 'eb-match-heads', 'aria-hidden': 'true' }, [
          K.h('span', { text: activity.leftLabel || '' }), K.h('span', { text: activity.rightLabel || '' })]));
      }
      box.appendChild(cols);
      el.appendChild(box);

      box.addEventListener('click', function (e) {
        if (sel && !(e.target.closest && e.target.closest('.eb-match-item'))) { sel = null; sync(); }
      });

      function svgEl(tag, attrs) {
        var n = document.createElementNS(SVGNS, tag);
        for (var k in attrs) n.setAttribute(k, attrs[k]);
        return n;
      }

      function makeItem(side, i, n, text) {
        var dot = K.h('span', { 'class': 'eb-match-dot', 'aria-hidden': 'true' });
        var num = K.h('span', { 'class': 'eb-match-n', 'aria-hidden': 'true', text: n });
        var txt = K.h('span', { 'class': 'eb-match-text', text: text == null ? '' : String(text) });
        var btn = K.h('button', {
          type: 'button', 'class': 'eb-match-item ' + (side === 'L' ? 'is-left' : 'is-right'),
          'data-side': side, 'data-i': i, 'data-eb-nogesture': true, disabled: !!results
        }, side === 'L' ? [num, txt, dot] : [dot, num, txt]);
        btn.addEventListener('click', function () {
          if (swallowClick) { swallowClick = false; return; }
          tap(side, i);
        });
        btn.addEventListener('pointerdown', function (e) { startDrag(e, side, i, btn); });
        return { btn: btn, dot: dot, n: n, text: text };
      }

      function leftOf(side, i) { return side === 'L' ? (L[i] !== null ? i : -1) : L.indexOf(i); }
      function pair(side, i, other) { return side === 'L' ? [i, other] : [other, i]; }

      function commit(l, r) {
        L = link(activity, { links: L }, l, r).links;
        sel = null;
        sync();
        onChange({ links: L.slice() });
      }

      function tap(side, i) {
        if (results) return;
        if (sel && sel.side === side && sel.i === i) { sel = null; sync(); return; }
        if (sel && sel.side !== side) { var p = pair(side, i, sel.i); commit(p[0], p[1]); return; }
        if (!sel) {
          var l = leftOf(side, i);
          if (l >= 0) {                       // pick the line up
            L[l] = null;
            sel = { side: side, i: i };
            sync();
            onChange({ links: L.slice() });
            return;
          }
        }
        sel = { side: side, i: i };
        sync();
      }

      function sync() {
        leftItems.forEach(function (it, i) {
          var r = L[i];
          var on = r !== null && rightItems[r];
          setState(it, 'L', i, !!on);
          it.btn.setAttribute('aria-label', it.n + ' ' + it.text +
            (on ? ', matched with ' + letter(r) + ') ' + rightItems[r].text : ', not matched'));
        });
        rightItems.forEach(function (it, j) {
          var l = L.indexOf(j);
          setState(it, 'R', j, l >= 0);
          it.btn.setAttribute('aria-label', it.n + ' ' + it.text +
            (l >= 0 ? ', matched with ' + leftItems[l].n + ' ' + leftItems[l].text : ''));
        });
        box.classList.toggle('is-picking', !!sel);
        draw();
      }

      function setState(it, side, i, linked) {
        var b = it.btn, on = !!sel && sel.side === side && sel.i === i;
        b.classList.toggle('is-linked', linked);
        b.classList.toggle('is-selected', on);
        b.classList.toggle('is-target', !!sel && sel.side !== side);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      }

      /* ---- geometry: layout coordinates inside .eb-match-cols ---- */
      function center(dot) {
        var x = dot.offsetWidth / 2, y = dot.offsetHeight / 2, n = dot;
        while (n && n !== cols) {
          x += n.offsetLeft;
          y += n.offsetTop;
          n = n.offsetParent;
          if (n && n !== cols) { x += n.clientLeft; y += n.clientTop; }
        }
        return { x: x, y: y };
      }
      function local(clientX, clientY) {
        var rect = cols.getBoundingClientRect();
        var sx = rect.width / (cols.offsetWidth || 1) || 1, sy = rect.height / (cols.offsetHeight || 1) || 1;
        return { x: (clientX - rect.left) / sx, y: (clientY - rect.top) / sy };
      }
      // Smooth S-curve; dir = +1 when it leaves a left dot (heads right), -1 from a right dot.
      function curve(a, b, dir) {
        var c = Math.max(24, Math.abs(b.x - a.x) * 0.45);
        return 'M' + r1(a.x) + ' ' + r1(a.y) + ' C' + r1(a.x + dir * c) + ' ' + r1(a.y) + ' ' +
          r1(b.x - dir * c) + ' ' + r1(b.y) + ' ' + r1(b.x) + ' ' + r1(b.y);
      }
      function r1(v) { return Math.round(v * 10) / 10; }

      function draw() {
        if (dead) return;
        while (lines.firstChild) lines.removeChild(lines.firstChild);
        L.forEach(function (r, i) {
          if (r === null || !rightItems[r] || !leftItems[i]) return;
          var cls = 'eb-match-line' + (results ? (results[i] ? ' is-ok' : ' is-bad') : '');
          lines.appendChild(svgEl('path', { 'class': cls, d: curve(center(leftItems[i].dot), center(rightItems[r].dot), 1) }));
        });
      }
      function schedule() {
        if (dead || raf) return;
        raf = (root.requestAnimationFrame || setTimeout)(function () { raf = 0; draw(); });
      }

      /* ---- pointer drag (mouse, pen, touch) ---- */
      function startDrag(e, side, i, src) {
        if (drag && drag.id === e.pointerId) onCancel(e);   // same pointer pressed again: its pointerup was lost
        if (results || drag || e.button > 0) return;
        drag = { id: e.pointerId, side: side, i: i, src: src, x: e.clientX, y: e.clientY, moved: false, before: null };
        try { src.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        src.addEventListener('pointermove', onMove);
        src.addEventListener('pointerup', onUp);
        src.addEventListener('pointercancel', onCancel);
        src.addEventListener('lostpointercapture', onLost);
      }
      function onMove(e) {
        if (!drag || e.pointerId !== drag.id) return;
        if (!drag.moved) {
          if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < DRAG_PX) return;
          drag.moved = true;
          var l = leftOf(drag.side, drag.i);
          if (l >= 0) { drag.before = L.slice(); L[l] = null; }   // the line follows the pointer now
          sel = { side: drag.side, i: drag.i };
          live.style.display = '';
          sync();
        }
        e.preventDefault();
        var from = (drag.side === 'L' ? leftItems : rightItems)[drag.i];
        livePath.setAttribute('d', curve(center(from.dot), local(e.clientX, e.clientY), drag.side === 'L' ? 1 : -1));
        hover(itemAt(e.clientX, e.clientY, drag.side === 'L' ? 'R' : 'L'));
      }
      function onUp(e) {
        if (!drag || e.pointerId !== drag.id) return;
        var d = drag;
        endDrag();
        if (!d.moved) return;                 // a tap: the click handler does the work
        swallowClick = true;
        setTimeout(function () { swallowClick = false; }, 0);
        var target = itemAt(e.clientX, e.clientY, d.side === 'L' ? 'R' : 'L');
        if (target) { var p = pair(d.side, d.i, target.i); commit(p[0], p[1]); return; }
        sel = null;
        sync();
        if (d.before) onChange({ links: L.slice() });   // dropped on nothing: the line is gone
      }
      function onCancel(e) {
        if (!drag || e.pointerId !== drag.id) return;
        var d = drag;
        endDrag();
        if (!d.moved) return;
        if (d.before) L = d.before;
        sel = null;
        sync();
      }
      // Capture lost without a pointerup/pointercancel (focus change, element moved, touch board
      // quirks): treat it as a cancel so the next press is not ignored. Only the element that holds
      // the capture counts: lostpointercapture bubbles, e.g. from the chip whose implicit touch
      // capture moves to the list when the drag starts.
      function onLost(e) { if (K.ownCaptureLost(drag, e, drag.src)) onCancel(e); }
      function endDrag() {
        if (!drag) return;
        var src = drag.src;
        src.removeEventListener('pointermove', onMove);
        src.removeEventListener('pointerup', onUp);
        src.removeEventListener('pointercancel', onCancel);
        src.removeEventListener('lostpointercapture', onLost);
        live.style.display = 'none';
        livePath.removeAttribute('d');
        hover(null);
        drag = null;
      }
      function itemAt(x, y, side) {
        var hit = document.elementFromPoint(x, y);
        var b = hit && hit.closest ? hit.closest('.eb-match-item') : null;
        if (!b || !cols.contains(b) || b.getAttribute('data-side') !== side) return null;
        return { i: +b.getAttribute('data-i') };
      }
      function hover(t) {
        var side = drag ? (drag.side === 'L' ? 'R' : 'L') : null;
        leftItems.concat(rightItems).forEach(function (it) {
          var on = !!t && it.btn.getAttribute('data-side') === side && +it.btn.getAttribute('data-i') === t.i;
          it.btn.classList.toggle('is-over', on);
        });
      }

      /* ---- redraw triggers ---- */
      var ro = null;
      if (typeof root.ResizeObserver === 'function') {
        ro = new root.ResizeObserver(schedule);
        ro.observe(cols);
        leftItems.concat(rightItems).forEach(function (it) { ro.observe(it.btn); });
      }
      root.addEventListener('resize', schedule);
      var fonts = document.fonts;
      if (fonts) {
        if (fonts.ready && fonts.ready.then) fonts.ready.then(schedule, function () { /* ignore */ });
        if (fonts.addEventListener) fonts.addEventListener('loadingdone', schedule);
      }

      sync();
      if (results) leftItems.forEach(function (it, i) { K.mark(it.btn, !!results[i]); });
      schedule();

      return function cleanup() {
        endDrag();
        dead = true;
        if (raf) (root.cancelAnimationFrame || clearTimeout)(raf);
        raf = 0;
        if (ro) ro.disconnect();
        root.removeEventListener('resize', schedule);
        if (fonts && fonts.removeEventListener) fonts.removeEventListener('loadingdone', schedule);
      };
    }
  };

  EB.activityTypes.match = T;
  if (typeof module !== 'undefined') module.exports = T;
})(typeof window !== 'undefined' ? window : globalThis);
