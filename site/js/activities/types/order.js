/* Activity type "order" — put the pieces of each item in the correct order.
 * Item: { pieces: [...], answer: [piece indices in the correct order], join: " " | "\n",
 *         accept?: [[…], …] (other valid orders), explain? }.  Unit = item.
 *   join " "  word scramble: chips in a wrapping row;  join "\n"  sentence ordering: a vertical list.
 * State: { order: number[][] }  current permutation of piece indices per item; the initial order is
 *   the pieces as given (the validator makes sure that is not already the answer).
 * Correct iff the order equals answer or one of accept.
 * Moving: drag a chip (pointer events: mouse, pen, touch; vertical rows drag by the ⋮⋮ handle on
 * touch) — the list reorders live under the pointer; or tap a chip, then tap the place to move it
 * to; a selected chip shows ◀ ▶ (▲ ▼) buttons; keyboard: Alt+←/→ or Alt+↑/↓ on a focused chip.
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  EB.activityTypes = EB.activityTypes || {};
  var K = EB.typeKit;
  var DRAG_PX = 6;

  function piecesOf(it) { return it && Array.isArray(it.pieces) ? it.pieces : []; }
  function vertical(it) { return !!it && typeof it.join === 'string' && it.join.indexOf('\n') >= 0; }
  function identity(n) { var o = []; for (var k = 0; k < n; k++) o.push(k); return o; }

  function isPerm(v, n) {
    if (!Array.isArray(v) || v.length !== n) return false;
    var seen = {};
    for (var k = 0; k < n; k++) {
      var x = v[k];
      if (typeof x !== 'number' || Math.floor(x) !== x || x < 0 || x >= n || seen[x]) return false;
      seen[x] = true;
    }
    return true;
  }

  function orders(activity, state) {
    var src = state && Array.isArray(state.order) ? state.order : [];
    return K.items(activity).map(function (it, i) {
      var n = piecesOf(it).length;
      return isPerm(src[i], n) ? src[i].slice() : identity(n);
    });
  }

  function same(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (var k = 0; k < a.length; k++) if (a[k] !== b[k]) return false;
    return true;
  }

  function okOrder(it, o) {
    if (!isPerm(it.answer, piecesOf(it).length)) return false;
    if (same(o, it.answer)) return true;
    return (Array.isArray(it.accept) ? it.accept : []).some(function (a) { return same(o, a); });
  }

  function moveIn(o, from, to) {
    o = o.slice();
    if (from < 0 || from >= o.length) return o;
    to = Math.max(0, Math.min(o.length - 1, to));
    var x = o.splice(from, 1)[0];
    o.splice(to, 0, x);
    return o;
  }

  // New state with the piece at position `from` of item i moved to position `to`.
  function move(activity, state, i, from, to) {
    var O = orders(activity, state);
    if (i >= 0 && i < O.length) O[i] = moveIn(O[i], from, to);
    return { order: O };
  }

  var T = {
    scorable: true,
    move: move,

    initialState: function (activity) { return { order: orders(activity, {}) }; },

    score: function (activity, state) {
      var O = orders(activity, state);
      return K.items(activity).map(function (it, i) { return okOrder(it, O[i]); });
    },

    reveal: function (activity, state, i) {
      var O = orders(activity, state), it = K.items(activity)[i];
      if (it && isPerm(it.answer, piecesOf(it).length)) O[i] = it.answer.slice();
      return { order: O };
    },

    clearWrong: function (activity, state, results) {
      var O = orders(activity, state);
      for (var i = 0; i < O.length; i++) if (!(results && results[i])) O[i] = identity(O[i].length);
      return { order: O };
    },

    render: function (el, activity, state, onChange, view) {
      var results = view && view.results;
      var O = orders(activity, state);
      var sel = null;               // { i, p }  item, piece index chosen by a tap
      var drag = null;              // { id, i, p, list, x, y, moved, ghost, before, last }
      var swallowClick = false;
      var lists = [];               // per item: { ol, lis: [li per piece index], chips, arrows }

      var live = K.h('p', { 'class': 'eb-order-live', 'aria-live': 'polite' });
      var wrap = K.h('div', { 'class': 'eb-t-list eb-order' + (results ? ' is-readonly' : ''), 'data-eb-nogesture': true });

      K.items(activity).forEach(function (it, i) {
        var vert = vertical(it);
        var L = { ol: null, lis: [], chips: [], vert: vert };
        piecesOf(it).forEach(function (text, p) {
          var chip = K.h('button', {
            type: 'button', 'class': 'eb-order-chip', 'data-eb-nogesture': true, disabled: !!results,
            text: text == null ? '' : String(text)
          });
          chip.addEventListener('click', function (e) {
            e.stopPropagation();
            if (swallowClick) { swallowClick = false; return; }
            tap(i, p);
          });
          chip.addEventListener('keydown', function (e) { onKey(e, i, p); });
          chip.addEventListener('pointerdown', function (e) { startDrag(e, i, p); });
          var kids = [];
          if (vert) {
            var grip = K.h('span', { 'class': 'eb-order-grip', 'aria-hidden': 'true', 'data-eb-nogesture': true, text: '⋮⋮' });
            grip.addEventListener('pointerdown', function (e) { startDrag(e, i, p); });
            kids.push(grip);
          }
          kids.push(chip);
          if (!results) {
            var back = arrow(vert ? '▲' : '◀', 'Move earlier', i, p, -1);
            var fwd = arrow(vert ? '▼' : '▶', 'Move later', i, p, 1);
            kids.push(K.h('span', { 'class': 'eb-order-arrows' }, [back, fwd]));
          }
          var li = K.h('li', { 'class': 'eb-order-piece', 'data-p': p }, kids);
          L.lis.push(li);
          L.chips.push(chip);
        });
        L.ol = K.h('ol', { 'class': 'eb-order-list ' + (vert ? 'is-col' : 'is-row'), 'data-eb-nogesture': true }, []);
        lists.push(L);
        wrap.appendChild(K.item(K.label(activity, i), [K.h('div', { 'class': 'eb-t-body' }, [L.ol])]));
        layout(i);
        if (results) K.mark(L.ol, !!results[i]);
      });
      wrap.appendChild(live);
      el.appendChild(wrap);

      wrap.addEventListener('click', function () { if (sel) { sel = null; syncSel(); } });

      function arrow(glyph, label, i, p, d) {
        var b = K.h('button', { type: 'button', 'class': 'eb-order-arrow', 'aria-label': label, 'data-eb-nogesture': true, text: glyph });
        b.addEventListener('click', function (e) {
          e.stopPropagation();
          var k = O[i].indexOf(p);
          step(i, k, k + d);
          if (b.disabled) lists[i].chips[p].focus({ preventScroll: true });   // reached the end: keep focus on the piece
        });
        return b;
      }

      /* ---- moves ---- */
      function step(i, from, to) {
        if (to < 0 || to >= O[i].length || from === to) return;
        var p = O[i][from];
        O[i] = moveIn(O[i], from, to);
        layout(i);
        say(i, p);
        commit();
      }

      function commit() { onChange({ order: O.map(function (o) { return o.slice(); }) }); }

      function say(i, p) {
        live.textContent = '"' + piecesOf(K.items(activity)[i])[p] + '" moved to position ' +
          (O[i].indexOf(p) + 1) + ' of ' + O[i].length + '.';
      }

      function tap(i, p) {
        if (results) return;
        if (sel && sel.i === i && sel.p !== p) {          // move the selected piece to this place
          var from = O[i].indexOf(sel.p), to = O[i].indexOf(p), moved = sel.p;
          sel = null;
          step(i, from, to);
          syncSel();
          lists[i].chips[moved].focus({ preventScroll: true });
          return;
        }
        sel = sel && sel.i === i && sel.p === p ? null : { i: i, p: p };
        syncSel();
      }

      function onKey(e, i, p) {
        if (results || !e.altKey || e.ctrlKey || e.metaKey) return;
        var d = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
        if (!d) return;
        e.preventDefault();
        e.stopPropagation();
        var k = O[i].indexOf(p);
        step(i, k, k + d);
      }

      /* ---- DOM sync ---- */
      // Put item i's pieces in DOM order O[i]; keeps keyboard focus where it was.
      function layout(i) {
        var L = lists[i], n = O[i].length, f = document.activeElement;
        O[i].forEach(function (p, k) {
          var li = L.lis[p];
          if (L.ol.children[k] !== li) L.ol.insertBefore(li, L.ol.children[k] || null);
          L.chips[p].setAttribute('aria-label', L.chips[p].textContent + ', position ' + (k + 1) + ' of ' + n);
          var arrows = li.querySelectorAll('.eb-order-arrow');
          if (arrows.length === 2) { arrows[0].disabled = k === 0; arrows[1].disabled = k === n - 1; }
        });
        if (f && f !== document.activeElement && L.ol.contains(f) && f.focus) f.focus({ preventScroll: true });
        syncSel();
      }

      function syncSel() {
        lists.forEach(function (L, i) {
          L.lis.forEach(function (li, p) {
            var on = !!sel && sel.i === i && sel.p === p;
            li.classList.toggle('is-selected', on);
            L.chips[p].setAttribute('aria-pressed', on ? 'true' : 'false');
          });
          L.ol.classList.toggle('is-picking', !!sel && sel.i === i);
        });
      }

      /* ---- pointer drag with live reordering ---- */
      function startDrag(e, i, p) {
        if (drag && drag.id === e.pointerId) onCancel(e);   // same pointer pressed again: its pointerup was lost
        if (results || drag || e.button > 0) return;
        var L = lists[i];
        drag = { id: e.pointerId, i: i, p: p, list: L.ol, x: e.clientX, y: e.clientY, moved: false, ghost: null, before: O[i].slice(), last: null };
        // Capture goes to the list (it never moves) only once the drag starts, so a plain tap
        // still clicks the chip; touch is implicitly captured by the chip until then.
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onCancel);
        L.ol.addEventListener('lostpointercapture', onLost);
      }
      function onMove(e) {
        if (!drag || e.pointerId !== drag.id) return;
        var L = lists[drag.i];
        if (!drag.moved) {
          if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < DRAG_PX) return;
          drag.moved = true;
          try { L.ol.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
          sel = null;
          syncSel();
          drag.ghost = K.h('div', { 'class': 'eb-order-ghost' + (L.vert ? ' is-col' : ''), 'aria-hidden': 'true', text: L.chips[drag.p].textContent });
          document.body.appendChild(drag.ghost);
          L.lis[drag.p].classList.add('is-dragging');
        }
        e.preventDefault();
        drag.ghost.style.left = e.clientX + 'px';
        drag.ghost.style.top = e.clientY + 'px';
        var t = pieceAt(e.clientX, e.clientY);
        if (t === null || t === drag.p) { drag.last = null; return; }
        if (t === drag.last) return;                 // just swapped with it: wait until we leave it
        var cur = O[drag.i].indexOf(drag.p), k = O[drag.i].indexOf(t);
        var r = L.lis[t].getBoundingClientRect(), past;
        if (L.vert) past = cur < k ? e.clientY > r.top + r.height / 2 : e.clientY < r.top + r.height / 2;
        else {
          var dr = L.lis[drag.p].getBoundingClientRect();
          var otherLine = r.top >= dr.bottom - 2 || r.bottom <= dr.top + 2;
          past = otherLine || (cur < k ? e.clientX > r.left + r.width / 2 : e.clientX < r.left + r.width / 2);
        }
        if (!past) return;
        O[drag.i] = moveIn(O[drag.i], cur, k);
        drag.last = t;
        layout(drag.i);
      }
      function onUp(e) {
        if (!drag || e.pointerId !== drag.id) return;
        var d = drag;
        endDrag();
        if (!d.moved) return;                        // a tap: the click handler does the work
        swallowClick = true;
        setTimeout(function () { swallowClick = false; }, 0);
        if (!same(d.before, O[d.i])) { say(d.i, d.p); commit(); }
      }
      function onCancel(e) {
        if (!drag || e.pointerId !== drag.id) return;
        var d = drag;
        endDrag();
        if (d.moved) { O[d.i] = d.before; layout(d.i); }
      }
      // Capture lost without a pointerup/pointercancel (focus change, element moved, touch board
      // quirks): treat it as a cancel so the next press is not ignored. Only the element that holds
      // the capture counts: lostpointercapture bubbles, e.g. from the chip whose implicit touch
      // capture moves to the list when the drag starts.
      function onLost(e) { if (K.ownCaptureLost(drag, e, drag.list)) onCancel(e); }
      function endDrag() {
        if (!drag) return;
        var ol = drag.list;
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onCancel);
        ol.removeEventListener('lostpointercapture', onLost);
        try { ol.releasePointerCapture(drag.id); } catch (err) { /* ignore */ }
        lists[drag.i].lis[drag.p].classList.remove('is-dragging');
        if (drag.ghost && drag.ghost.parentNode) drag.ghost.parentNode.removeChild(drag.ghost);
        drag = null;
      }
      function pieceAt(x, y) {
        var hit = document.elementFromPoint(x, y);
        var li = hit && hit.closest ? hit.closest('.eb-order-piece') : null;
        return li && drag && drag.list.contains(li) ? +li.getAttribute('data-p') : null;
      }

      return endDrag;
    }
  };

  EB.activityTypes.order = T;
  if (typeof module !== 'undefined') module.exports = T;
})(typeof window !== 'undefined' ? window : globalThis);
