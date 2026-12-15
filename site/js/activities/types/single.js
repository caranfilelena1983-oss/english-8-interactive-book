/* Activity type "single" — one choice per item, radio rows labelled a/b/c.
 * Item: { q, options: [...], answer: index }.  Unit = item.
 * State: { picked: (number|null)[] }  option index per item.
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  EB.activityTypes = EB.activityTypes || {};
  var K = EB.typeKit;
  var LETTERS = 'abcdefghij';
  var uid = 0;

  function picked(activity, state) { return K.list(state, 'picked', K.items(activity).length, null); }

  var T = {
    scorable: true,

    initialState: function (activity) { return { picked: picked(activity, {}) }; },

    score: function (activity, state) {
      var p = picked(activity, state);
      return K.items(activity).map(function (it, i) { return p[i] !== null && p[i] === it.answer; });
    },

    reveal: function (activity, state, i) {
      var p = picked(activity, state);
      var it = K.items(activity)[i];
      if (it) p[i] = it.answer;
      return { picked: p };
    },

    clearWrong: function (activity, state, results) {
      var p = picked(activity, state);
      for (var i = 0; i < p.length; i++) if (!(results && results[i])) p[i] = null;
      return { picked: p };
    },

    render: function (el, activity, state, onChange, view) {
      var results = view && view.results;
      var p = picked(activity, state);
      var group = 'eb-single-' + (++uid);
      var wrap = K.h('div', { 'class': 'eb-t-list eb-single' });

      K.items(activity).forEach(function (it, i) {
        var rows = (it.options || []).map(function (opt, j) {
          var input = K.h('input', {
            type: 'radio', name: group + '-' + i, value: String(j), 'class': 'eb-single-radio',
            disabled: !!results
          });
          input.checked = p[i] === j;
          input.addEventListener('change', function () {
            if (!input.checked) return;
            p[i] = j;
            onChange({ picked: p.slice() });
          });
          return K.h('label', { 'class': 'eb-single-row' + (results ? ' is-readonly' : '') }, [
            input,
            K.h('span', { 'class': 'eb-single-letter', 'aria-hidden': 'true', text: LETTERS.charAt(j) }),
            K.h('span', { 'class': 'eb-single-opt', text: opt })
          ]);
        });
        var q = K.h('p', { 'class': 'eb-t-q', id: group + '-q' + i, text: it.q || '' });
        var box = K.h('div', { 'class': 'eb-single-opts', role: 'radiogroup', 'aria-labelledby': group + '-q' + i }, rows);
        wrap.appendChild(K.item(K.label(activity, i), [K.h('div', { 'class': 'eb-t-body' }, [q, box])]));
        if (results) {
          var target = p[i] !== null && rows[p[i]] ? rows[p[i]] : q;
          K.mark(target, !!results[i]);
        }
      });
      el.appendChild(wrap);
    }
  };

  EB.activityTypes.single = T;
  if (typeof module !== 'undefined') module.exports = T;
})(typeof window !== 'undefined' ? window : globalThis);
