/* Activity type "dragfill" — word bank above a text with inline gaps.
 * Activity: { bank: [...], text: "… {{0}} … {{1}} …", answers: [...], acceptSets?: [[...], …] }
 *   (gap i <-> answers[i]). acceptSets: other complete assignments that are also right (e.g. two
 *   words that fit either of two gaps). An alternative counts for a gap only when every gap where
 *   it differs from answers holds the alternative's word — half of a swap is still wrong.
 * Unit = gap.  State: { placed: (number|null)[] }  bank index per gap; each chip used at most once.
 * Drag a chip (or a filled gap's word) onto a gap with pointer events, or tap chip then tap gap;
 * tapping a filled gap (with no chip selected) sends its word back to the bank.
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  EB.activityTypes = EB.activityTypes || {};
  var K = EB.typeKit;
  var DRAG_PX = 6;

  function bank(activity) { return (activity && activity.bank) || []; }
  function answers(activity) { return (activity && activity.answers) || []; }
  function placed(activity, state) { return K.list(state, 'placed', answers(activity).length, null); }
  function same(a, b) { return EB.answers.normalize(a) === EB.answers.normalize(b); }

  function word(activity, p, j) {
    var b = bank(activity);
    return p[j] !== null && p[j] >= 0 && p[j] < b.length ? b[p[j]] : null;
  }

  // An alternative assignment is active when every gap where it differs from the key holds its word.
  function activeAlt(activity, p, alt) {
    var ans = answers(activity);
    if (!Array.isArray(alt) || alt.length !== ans.length) return false;
    for (var j = 0; j < ans.length; j++) {
      if (same(alt[j], ans[j])) continue;
      var w = word(activity, p, j);
      if (w === null || !same(w, alt[j])) return false;
    }
    return true;
  }

  function gapOk(activity, p, i) {
    var w = word(activity, p, i);
    if (w === null) return false;
    if (same(w, answers(activity)[i])) return true;
    var alts = (activity && activity.acceptSets) || [];
    for (var k = 0; k < alts.length; k++) if (activeAlt(activity, p, alts[k]) && same(w, alts[k][i])) return true;
    return false;
  }

  var T = {
    scorable: true,

    initialState: function (activity) { return { placed: placed(activity, {}) }; },

    score: function (activity, state) {
      var p = placed(activity, state);
      return answers(activity).map(function (a, i) { return gapOk(activity, p, i); });
    },

    // Fill gap i with a matching chip: a free one first, else one sitting in a wrong gap.
    reveal: function (activity, state, i) {
      var p = placed(activity, state), b = bank(activity), want = answers(activity)[i];
      if (want === undefined || gapOk(activity, p, i)) return { placed: p };
      var free = -1, stolen = -1;
      for (var j = 0; j < b.length; j++) {
        if (!same(b[j], want)) continue;
        var at = p.indexOf(j);
        if (at < 0) { free = j; break; }
        if (stolen < 0 && at !== i && !gapOk(activity, p, at)) stolen = j;
      }
      var pick = free >= 0 ? free : stolen;
      if (pick < 0) return { placed: p };
      var from = p.indexOf(pick);
      if (from >= 0) p[from] = null;
      p[i] = pick;
      return { placed: p };
    },

    clearWrong: function (activity, state, results) {
      var p = placed(activity, state);
      for (var i = 0; i < p.length; i++) if (!(results && results[i])) p[i] = null;
      return { placed: p };
    },

    // Which bank chips are in a gap (true = used / greyed).
    usedChips: function (activity, state) {
      var p = placed(activity, state);
      return bank(activity).map(function (w, j) { return p.indexOf(j) >= 0; });
    },

    render: function (el, activity, state, onChange, view) {
      var results = view && view.results;
      var p = placed(activity, state);
      var words = bank(activity);
      var selected = null;          // bank index chosen by a tap, waiting for a gap
      var drag = null;              // { id, chip, fromGap, x, y, moved, ghost }
      var swallowClick = false;

      var chips = words.map(function (w, j) {
        var c = K.h('button', { type: 'button', 'class': 'eb-df-chip', 'data-eb-nogesture': true, text: w, disabled: !!results });
        c.addEventListener('click', function () {
          if (swallowClick) { swallowClick = false; return; }
          if (p.indexOf(j) >= 0) return;
          selected = selected === j ? null : j;
          sync();
        });
        c.addEventListener('pointerdown', function (e) { startDrag(e, j, -1, c); });
        return c;
      });

      var gaps = [];
      var textEl = K.h('div', { 'class': 'eb-df-text' });
      String(activity.text || '').split(/\{\{(\d+)\}\}/).forEach(function (part, k) {
        if (k % 2 === 0) { if (part) textEl.appendChild(document.createTextNode(part)); return; }
        var i = +part;
        var g = K.h('button', { type: 'button', 'class': 'eb-df-gap', 'data-gap': i, 'data-eb-nogesture': true, disabled: !!results });
        g.addEventListener('click', function () {
          if (swallowClick) { swallowClick = false; return; }
          if (selected !== null) put(selected, i);
          else if (p[i] !== null) put(null, i);
        });
        g.addEventListener('pointerdown', function (e) { if (p[i] !== null) startDrag(e, p[i], i, g); });
        gaps[i] = g;
        textEl.appendChild(g);
      });

      var bankEl = K.h('div', { 'class': 'eb-df-bank', role: 'group', 'aria-label': 'Word bank' }, chips);
      var box = K.h('div', { 'class': 'eb-dragfill' }, [bankEl, textEl]);
      el.appendChild(box);

      function put(chip, i) {
        if (chip !== null) {
          var from = p.indexOf(chip);
          if (from >= 0) p[from] = null;
        }
        p[i] = chip;
        selected = null;
        sync();
        onChange({ placed: p.slice() });
      }

      function sync() {
        chips.forEach(function (c, j) {
          var used = p.indexOf(j) >= 0;
          c.classList.toggle('is-used', used);
          c.classList.toggle('is-selected', selected === j);
          c.setAttribute('aria-pressed', selected === j ? 'true' : 'false');
          c.setAttribute('aria-disabled', used ? 'true' : 'false');
        });
        gaps.forEach(function (g, i) {
          if (!g) return;
          var w = p[i] !== null && words[p[i]] !== undefined ? words[p[i]] : '';
          g.textContent = w;
          g.classList.toggle('is-filled', !!w);
          g.classList.toggle('is-target', selected !== null);
          g.setAttribute('aria-label', 'Gap ' + (i + 1) + (w ? ': ' + w : ', empty'));
          if (results) K.mark(g, !!results[i]);
        });
        box.classList.toggle('eb-df-picking', selected !== null);
      }

      /* ---- pointer drag (mouse, pen, touch) ---- */
      function startDrag(e, chip, fromGap, src) {
        if (drag && drag.id === e.pointerId) onCancel(e);   // same pointer pressed again: its pointerup was lost
        if (results || e.button > 0 || (fromGap < 0 && p.indexOf(chip) >= 0)) return;
        drag = { id: e.pointerId, chip: chip, fromGap: fromGap, src: src, x: e.clientX, y: e.clientY, moved: false, ghost: null };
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
          drag.ghost = K.h('div', { 'class': 'eb-df-ghost', 'aria-hidden': 'true', text: words[drag.chip] });
          document.body.appendChild(drag.ghost);
          drag.src.classList.add('is-dragging');
        }
        e.preventDefault();
        drag.ghost.style.left = e.clientX + 'px';
        drag.ghost.style.top = e.clientY + 'px';
        hover(gapAt(e.clientX, e.clientY));
      }
      function onUp(e) {
        if (!drag || e.pointerId !== drag.id) return;
        var d = drag;
        endDrag();
        if (!d.moved) return;           // a tap: the click handler does the work
        swallowClick = true;
        setTimeout(function () { swallowClick = false; }, 0);
        var target = gapAt(e.clientX, e.clientY);
        if (target >= 0) { if (target !== d.fromGap) put(d.chip, target); }
        else if (d.fromGap >= 0) put(null, d.fromGap);   // dropped outside a gap: back to the bank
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
        if (drag.ghost && drag.ghost.parentNode) drag.ghost.parentNode.removeChild(drag.ghost);
        hover(-1);
        drag = null;
      }
      function gapAt(x, y) {
        var hit = document.elementFromPoint(x, y);
        var g = hit && hit.closest ? hit.closest('.eb-df-gap') : null;
        return g && textEl.contains(g) ? +g.getAttribute('data-gap') : -1;
      }
      function hover(i) {
        gaps.forEach(function (g, k) { if (g) g.classList.toggle('is-over', k === i); });
      }

      sync();
      return endDrag;
    }
  };

  EB.activityTypes.dragfill = T;
  if (typeof module !== 'undefined') module.exports = T;
})(typeof window !== 'undefined' ? window : globalThis);
