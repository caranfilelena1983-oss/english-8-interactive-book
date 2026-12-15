/* Activity type "sort" — put words into columns (a chart / categories).
 * Activity: { columns: ["Countable", "Uncountable"], words: [...], answers: [...] }
 *   answers[i] = column index for words[i].  Unit = word.
 * State: { placed: (number|null)[] }  column index per word; null = still in the word bank.
 * Word bank on top, columns below as drop zones. Drag a word (pointer events: mouse, pen, touch) onto
 * a column or back onto the bank, or tap a word then tap a column (Enter on the word, then on the
 * column head, with the keyboard); tapping a placed word sends it back to the bank.
 * After Check every word gets ✓/✗ (a word left in the bank is wrong) and nothing can be moved.
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  EB.activityTypes = EB.activityTypes || {};
  var K = EB.typeKit;
  var DRAG_PX = 6;

  function columns(a) { return a && Array.isArray(a.columns) ? a.columns : []; }
  function words(a) { return a && Array.isArray(a.words) ? a.words : []; }
  function answers(a) { return a && Array.isArray(a.answers) ? a.answers : []; }

  function col(activity, c) {
    return typeof c === 'number' && Math.floor(c) === c && c >= 0 && c < columns(activity).length ? c : null;
  }

  function placed(activity, state) {
    return K.list(state, 'placed', words(activity).length, null).map(function (c) { return col(activity, c); });
  }

  // New state with word w in column c (null or a bad column = back to the bank).
  function place(activity, state, w, c) {
    var P = placed(activity, state);
    if (w >= 0 && w < P.length) P[w] = col(activity, c);
    return { placed: P };
  }

  var T = {
    scorable: true,
    place: place,

    initialState: function (activity) { return { placed: placed(activity, {}) }; },

    score: function (activity, state) {
      var P = placed(activity, state), ans = answers(activity);
      return words(activity).map(function (w, i) { return P[i] !== null && P[i] === ans[i]; });
    },

    reveal: function (activity, state, i) {
      var c = col(activity, answers(activity)[i]);
      if (c === null || i < 0 || i >= words(activity).length) return { placed: placed(activity, state) };
      return place(activity, state, i, c);
    },

    clearWrong: function (activity, state, results) {
      var P = placed(activity, state);
      for (var i = 0; i < P.length; i++) if (!(results && results[i])) P[i] = null;
      return { placed: P };
    },

    render: function (el, activity, state, onChange, view) {
      var results = view && view.results;
      var P = placed(activity, state);
      var sel = null;               // word index chosen by a tap, waiting for a column
      var drag = null;              // { id, w, src, x, y, moved, ghost }
      var swallowClick = false;

      var chips = words(activity).map(function (text, w) {
        var c = K.h('button', {
          type: 'button', 'class': 'eb-sort-chip', 'data-eb-nogesture': true, disabled: !!results,
          text: text == null ? '' : String(text)
        });
        c.addEventListener('click', function (e) {
          e.stopPropagation();
          if (swallowClick) { swallowClick = false; return; }
          tapWord(w);
        });
        c.addEventListener('pointerdown', function (e) { startDrag(e, w, c); });
        return c;
      });

      var bank = K.h('div', { 'class': 'eb-sort-bank', role: 'group', 'aria-label': 'Word bank', 'data-eb-nogesture': true });
      bank.addEventListener('click', function () { if (sel !== null) { sel = null; sync(); } });

      var cols = columns(activity).map(function (name, c) {
        var head = K.h('button', { type: 'button', 'class': 'eb-sort-head', 'data-eb-nogesture': true, disabled: !!results, text: String(name) });
        var drop = K.h('div', { 'class': 'eb-sort-drop' });
        var box = K.h('div', { 'class': 'eb-sort-col', 'data-col': c, role: 'group', 'aria-label': String(name), 'data-eb-nogesture': true }, [head, drop]);
        box.addEventListener('click', function (e) {
          e.stopPropagation();
          if (results || sel === null) return;
          put(sel, c);
        });
        return { box: box, head: head, drop: drop, name: String(name) };
      });
      var grid = K.h('div', { 'class': 'eb-sort-cols' }, cols.map(function (x) { return x.box; }));
      grid.style.setProperty('--sort-n', String(Math.max(1, cols.length)));
      grid.style.setProperty('--sort-n-phone', String(Math.max(1, Math.min(2, cols.length))));

      var wrap = K.h('div', { 'class': 'eb-sort' + (results ? ' is-readonly' : ''), 'data-eb-nogesture': true }, [bank, grid]);
      wrap.addEventListener('click', function () { if (sel !== null) { sel = null; sync(); } });
      el.appendChild(wrap);

      function tapWord(w) {
        if (results) return;
        if (P[w] !== null) {
          if (sel !== null && sel !== w) put(sel, P[w]);   // drop the selected word into this column
          else put(w, null);                               // send the placed word back to the bank
          return;
        }
        sel = sel === w ? null : w;
        sync();
      }

      function put(w, c) {
        var f = document.activeElement;
        P = place(activity, { placed: P }, w, c).placed;
        sel = null;
        sync();
        if (f && f !== document.activeElement && wrap.contains(f) && f.focus) f.focus({ preventScroll: true });
        onChange({ placed: P.slice() });
      }

      function sync() {
        var f = document.activeElement;
        // Each container holds its chips in word order; only misplaced chips are moved (a chip
        // being dragged keeps its pointer capture).
        [bank].concat(cols.map(function (x) { return x.drop; })).forEach(function (box, k) {
          var mine = chips.filter(function (chip, w) {
            return k === 0 ? !(P[w] !== null && cols[P[w]]) : P[w] === k - 1;
          });
          mine.forEach(function (chip, n) {
            if (box.children[n] !== chip) box.insertBefore(chip, box.children[n] || null);
          });
        });
        chips.forEach(function (chip, w) {
          chip.classList.toggle('is-placed', P[w] !== null);
          chip.classList.toggle('is-selected', sel === w);
          chip.setAttribute('aria-pressed', sel === w ? 'true' : 'false');
          chip.setAttribute('aria-label', words(activity)[w] + (P[w] !== null && cols[P[w]] ? ', in ' + cols[P[w]].name : ', in the word bank'));
        });
        wrap.classList.toggle('is-picking', sel !== null);
        bank.classList.toggle('is-empty', !bank.firstChild);
        if (f && f !== document.activeElement && wrap.contains(f) && f.focus) f.focus({ preventScroll: true });
      }

      /* ---- pointer drag (mouse, pen, touch) ---- */
      function startDrag(e, w, src) {
        if (drag && drag.id === e.pointerId) onCancel(e);   // same pointer pressed again: its pointerup was lost
        if (results || drag || e.button > 0) return;
        drag = { id: e.pointerId, w: w, src: src, x: e.clientX, y: e.clientY, moved: false, ghost: null };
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
          sel = null;
          sync();
          drag.ghost = K.h('div', { 'class': 'eb-sort-ghost', 'aria-hidden': 'true', text: chips[drag.w].textContent });
          document.body.appendChild(drag.ghost);
          drag.src.classList.add('is-dragging');
          wrap.classList.add('is-dragging');
        }
        e.preventDefault();
        drag.ghost.style.left = e.clientX + 'px';
        drag.ghost.style.top = e.clientY + 'px';
        hover(zoneAt(e.clientX, e.clientY));
      }
      function onUp(e) {
        if (!drag || e.pointerId !== drag.id) return;
        var d = drag;
        endDrag();
        if (!d.moved) return;                         // a tap: the click handler does the work
        swallowClick = true;
        setTimeout(function () { swallowClick = false; }, 0);
        var z = zoneAt(e.clientX, e.clientY);
        if (z === undefined) { if (P[d.w] !== null) put(d.w, null); return; }   // outside: back to the bank
        if (z !== P[d.w]) put(d.w, z);
      }
      function onCancel(e) { if (drag && e.pointerId === drag.id) endDrag(); }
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
        src.classList.remove('is-dragging');
        wrap.classList.remove('is-dragging');
        if (drag.ghost && drag.ghost.parentNode) drag.ghost.parentNode.removeChild(drag.ghost);
        hover(undefined);
        drag = null;
      }
      // column index under the point, null for the word bank, undefined for neither
      function zoneAt(x, y) {
        var hit = document.elementFromPoint(x, y);
        if (!hit || !hit.closest) return undefined;
        var c = hit.closest('.eb-sort-col');
        if (c && grid.contains(c)) return +c.getAttribute('data-col');
        var b = hit.closest('.eb-sort-bank');
        return b === bank ? null : undefined;
      }
      function hover(z) {
        cols.forEach(function (x, c) { x.box.classList.toggle('is-over', z === c); });
        bank.classList.toggle('is-over', z === null);
      }

      sync();
      if (results) chips.forEach(function (chip, w) { K.mark(chip, !!results[w]); });
      return endDrag;
    }
  };

  EB.activityTypes.sort = T;
  if (typeof module !== 'undefined') module.exports = T;
})(typeof window !== 'undefined' ? window : globalThis);
