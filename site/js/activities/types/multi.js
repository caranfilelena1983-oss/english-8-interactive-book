/* Activity type "multi" — tick ALL correct options (checkbox rows labelled a/b/c).
 * Item: { q, options: [...], answers: [indices of every correct option], explain? }.  Unit = item.
 * State: { picked: number[][] }  sorted, distinct option indices per item.
 * A unit is correct only when the ticked set equals the answers set exactly (no partial credit:
 * a missing or an extra tick makes the item wrong).  After Check the question gets ✓/✗.
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  EB.activityTypes = EB.activityTypes || {};
  var K = EB.typeKit;
  var LETTERS = 'abcdefghijklmnopqrstuvwxyz';
  var uid = 0;

  function optsOf(it) { return it && Array.isArray(it.options) ? it.options : []; }

  // sorted, distinct integers in [0, n)
  function clean(v, n) {
    if (!Array.isArray(v)) return [];
    var out = [];
    v.forEach(function (k) {
      if (typeof k === 'number' && Math.floor(k) === k && k >= 0 && k < n && out.indexOf(k) < 0) out.push(k);
    });
    return out.sort(function (a, b) { return a - b; });
  }

  function picked(activity, state) {
    var src = state && Array.isArray(state.picked) ? state.picked : [];
    return K.items(activity).map(function (it, i) { return clean(src[i], optsOf(it).length); });
  }

  function want(it) { return clean(it && it.answers, optsOf(it).length); }

  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    for (var k = 0; k < a.length; k++) if (a[k] !== b[k]) return false;
    return true;
  }

  // New state with option j of item i ticked / unticked.
  function toggle(activity, state, i, j) {
    var p = picked(activity, state), it = K.items(activity)[i];
    if (!it || !(j >= 0 && j < optsOf(it).length)) return { picked: p };
    var at = p[i].indexOf(j);
    if (at >= 0) p[i].splice(at, 1); else p[i] = clean(p[i].concat([j]), optsOf(it).length);
    return { picked: p };
  }

  var T = {
    scorable: true,
    toggle: toggle,

    initialState: function (activity) { return { picked: picked(activity, {}) }; },

    score: function (activity, state) {
      var p = picked(activity, state);
      return K.items(activity).map(function (it, i) {
        var w = want(it);
        return w.length > 0 && sameSet(p[i], w);
      });
    },

    reveal: function (activity, state, i) {
      var p = picked(activity, state), it = K.items(activity)[i];
      if (it) p[i] = want(it);
      return { picked: p };
    },

    clearWrong: function (activity, state, results) {
      var p = picked(activity, state);
      for (var i = 0; i < p.length; i++) if (!(results && results[i])) p[i] = [];
      return { picked: p };
    },

    render: function (el, activity, state, onChange, view) {
      var results = view && view.results;
      var p = picked(activity, state);
      var group = 'eb-multi-' + (++uid);
      var wrap = K.h('div', { 'class': 'eb-t-list eb-multi' });

      K.items(activity).forEach(function (it, i) {
        var rows = optsOf(it).map(function (opt, j) {
          var input = K.h('input', { type: 'checkbox', value: String(j), 'class': 'eb-multi-box', disabled: !!results });
          input.checked = p[i].indexOf(j) >= 0;
          input.addEventListener('change', function () {
            p = toggle(activity, { picked: p }, i, j).picked;
            input.checked = p[i].indexOf(j) >= 0;
            onChange({ picked: p.map(function (r) { return r.slice(); }) });
          });
          return K.h('label', { 'class': 'eb-multi-row' + (results ? ' is-readonly' : '') }, [
            input,
            K.h('span', { 'class': 'eb-multi-letter', 'aria-hidden': 'true', text: j < LETTERS.length ? LETTERS.charAt(j) : String(j + 1) }),
            K.h('span', { 'class': 'eb-multi-opt', text: opt == null ? '' : String(opt) })
          ]);
        });
        var q = K.h('p', { 'class': 'eb-t-q', id: group + '-q' + i, text: it.q || '' });
        var box = K.h('div', { 'class': 'eb-multi-opts', role: 'group', 'aria-labelledby': group + '-q' + i }, rows);
        wrap.appendChild(K.item(K.label(activity, i), [K.h('div', { 'class': 'eb-t-body' }, [q, box])]));
        if (results) K.mark(q, !!results[i]);
      });
      el.appendChild(wrap);
    }
  };

  EB.activityTypes.multi = T;
  if (typeof module !== 'undefined') module.exports = T;
})(typeof window !== 'undefined' ? window : globalThis);
