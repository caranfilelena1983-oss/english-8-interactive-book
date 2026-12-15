/* Activity type "choice" — pick an option inside a sentence (one or more gaps per item).
 * Item: { text: "Wearing uniforms {{0}} school pride.", gaps: [{ options: [...], answer: k, accept?: [k, …] }], explain? }
 *   {{k}} places gaps[k] in the sentence.  Units = every gap of every item, in order (item, then gap).
 *   accept (optional): every option index that also scores correct when two or more options are right;
 *   answer is always correct and is the one Show answers / the key display.
 * State: { picked: (number|null)[][] }  option index per gap per item.  Index-based scoring.
 * Each gap is a native <select> (placeholder "…" first); after Check it is disabled and gets ✓/✗.
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  EB.activityTypes = EB.activityTypes || {};
  var K = EB.typeKit;

  function gapsOf(it) { return it && Array.isArray(it.gaps) ? it.gaps : []; }

  // "A {{0}} b" -> [{text:"A "}, {gap:0}, {text:" b"}]
  function parse(text) {
    var out = [];
    String(text == null ? '' : text).split(/\{\{(\d+)\}\}/).forEach(function (piece, k) {
      if (k % 2 === 0) { if (piece) out.push({ text: piece }); } else out.push({ gap: +piece });
    });
    return out;
  }

  function picked(activity, state) {
    var src = state && Array.isArray(state.picked) ? state.picked : [];
    return K.items(activity).map(function (it, i) {
      return K.list({ p: Array.isArray(src[i]) ? src[i] : [] }, 'p', gapsOf(it).length, null).map(function (v) {
        return typeof v === 'number' && isFinite(v) ? v : null;
      });
    });
  }

  // Is option index v right for gap gp? answer always; any index listed in accept too.
  function gapOk(gp, v) {
    if (v === null || v === undefined || !gp) return false;
    if (v === gp.answer) return true;
    return Array.isArray(gp.accept) && gp.accept.indexOf(v) >= 0;
  }

  // flat unit index -> { i: item, g: gap } (null when out of range)
  function locate(activity, u) {
    var items = K.items(activity);
    for (var i = 0; i < items.length; i++) {
      var n = gapsOf(items[i]).length;
      if (u < n) return u >= 0 ? { i: i, g: u } : null;
      u -= n;
    }
    return null;
  }

  var T = {
    scorable: true,
    parse: parse,
    gapOk: gapOk,

    initialState: function (activity) { return { picked: picked(activity, {}) }; },

    score: function (activity, state) {
      var p = picked(activity, state), out = [];
      K.items(activity).forEach(function (it, i) {
        gapsOf(it).forEach(function (gp, g) { out.push(gapOk(gp, p[i][g])); });
      });
      return out;
    },

    reveal: function (activity, state, u) {
      var p = picked(activity, state), at = locate(activity, u);
      if (at) {
        var a = gapsOf(K.items(activity)[at.i])[at.g].answer;
        if (typeof a === 'number') p[at.i][at.g] = a;
      }
      return { picked: p };
    },

    clearWrong: function (activity, state, results) {
      var p = picked(activity, state), u = 0;
      p.forEach(function (row) {
        for (var g = 0; g < row.length; g++, u++) if (!(results && results[u])) row[g] = null;
      });
      return { picked: p };
    },

    render: function (el, activity, state, onChange, view) {
      var results = view && view.results;
      var p = picked(activity, state);
      var wrap = K.h('div', { 'class': 'eb-t-list eb-choice' });
      var u = 0;

      function makeGap(i, g, gp, unit, count) {
        var opts = Array.isArray(gp.options) ? gp.options : [];
        var longest = 1;
        opts.forEach(function (o) { longest = Math.max(longest, String(o).length); });
        var sel = K.h('select', {
          'class': 'eb-choice-select', 'data-eb-nogesture': true, disabled: !!results,
          'aria-label': 'Gap ' + (count > 1 ? K.label(activity, i) + '.' + (g + 1) : K.label(activity, i)) + ': choose an answer'
        });
        sel.style.width = Math.min(longest + 4, 40) + 'ch';
        sel.appendChild(K.h('option', { value: '', text: '…', disabled: true }));
        opts.forEach(function (o, k) { sel.appendChild(K.h('option', { value: String(k), text: String(o) })); });
        sel.value = p[i][g] !== null && p[i][g] < opts.length ? String(p[i][g]) : '';
        sel.addEventListener('change', function () {
          p[i][g] = sel.value === '' ? null : +sel.value;
          onChange({ picked: p.map(function (r) { return r.slice(); }) });
        });
        var gap = K.h('span', { 'class': 'eb-choice-gap' }, [sel]);
        if (results) K.mark(gap, !!results[unit]);
        return gap;
      }

      K.items(activity).forEach(function (it, i) {
        var gaps = gapsOf(it);
        var kids = [], seen = {};
        var pieces = parse(it.text);
        gaps.forEach(function (gp, g) { if (!pieces.some(function (x) { return x.gap === g; })) pieces.push({ gap: g }); });
        pieces.forEach(function (x) {
          if (x.gap === undefined) { kids.push(x.text); return; }
          var gp = gaps[x.gap];
          if (!gp || seen[x.gap]) return;
          seen[x.gap] = true;
          kids.push(makeGap(i, x.gap, gp, u + x.gap, gaps.length));
        });
        u += gaps.length;
        wrap.appendChild(K.item(K.label(activity, i), [K.h('div', { 'class': 'eb-t-body' }, [K.h('p', { 'class': 'eb-t-q' }, kids)])]));
      });
      el.appendChild(wrap);
    }
  };

  EB.activityTypes.choice = T;
  if (typeof module !== 'undefined') module.exports = T;
})(typeof window !== 'undefined' ? window : globalThis);
