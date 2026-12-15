/* Activity type "typein" — inline text gaps typed by the learner.
 * Item: { prompt: "…{{}}…", accept: [...] }  one gap ({{}} missing => the gap goes at the end), or
 *       { prompt: "…{{}}…{{}}…", accepts: [[...], [...]] }  several gaps, one accept list per {{}}
 *       in order (the prompt has exactly accepts.length {{}}).
 * Unit = gap: every gap of every item, in order (item, then gap); a single-gap item is one unit.
 * State: { values: string[] }  one value per unit.  Checked with EB.answers.accepts against that
 * gap's own list only. reveal fills one gap with its first form; clearWrong blanks wrong gaps.
 * Enter moves to the next gap.
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  EB.activityTypes = EB.activityTypes || {};
  var K = EB.typeKit;

  // One accept list per gap of an item.
  function gapAccepts(it) {
    if (it && Array.isArray(it.accepts)) return it.accepts.map(function (a) { return a || []; });
    return [(it && it.accept) || []];
  }

  // Every gap of the activity in order: { item, gap, accept }.
  function units(activity) {
    var out = [];
    K.items(activity).forEach(function (it, i) {
      gapAccepts(it).forEach(function (acc, g) { out.push({ item: i, gap: g, accept: acc }); });
    });
    return out;
  }

  function values(activity, state) { return K.list(state, 'values', units(activity).length, ''); }

  function gapSize(accept) {
    var n = 4;
    (accept || []).forEach(function (a) { n = Math.max(n, String(a).length); });
    return Math.min(n + 2, 40);
  }

  var T = {
    scorable: true,

    initialState: function (activity) { return { values: values(activity, {}) }; },

    score: function (activity, state) {
      var v = values(activity, state);
      return units(activity).map(function (u, k) { return EB.answers.accepts(v[k], u.accept); });
    },

    reveal: function (activity, state, i) {
      var v = values(activity, state);
      var u = units(activity)[i];
      if (u && u.accept.length) v[i] = String(u.accept[0]);
      return { values: v };
    },

    clearWrong: function (activity, state, results) {
      var v = values(activity, state);
      for (var i = 0; i < v.length; i++) if (!(results && results[i])) v[i] = '';
      return { values: v };
    },

    render: function (el, activity, state, onChange, view) {
      var results = view && view.results;
      var v = values(activity, state);
      var inputs = [];
      var wrap = K.h('div', { 'class': 'eb-t-list eb-typein' });

      var k = 0;
      K.items(activity).forEach(function (it, i) {
        var accs = gapAccepts(it);
        var parts = String(it.prompt || '').split('{{}}');
        while (parts.length < accs.length + 1) parts.push('');
        var kids = [parts[0]];
        accs.forEach(function (acc, g) {
          var u = k++;
          var input = K.h('input', {
            type: 'text', 'class': 'eb-typein-input', size: gapSize(acc),
            autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false',
            enterkeyhint: 'next', readonly: !!results,
            'aria-label': 'Answer ' + K.label(activity, i) + (accs.length > 1 ? ', gap ' + (g + 1) : '')
          });
          input.value = v[u];
          input.addEventListener('input', function () {
            v[u] = input.value;
            onChange({ values: v.slice() });
          });
          input.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            var next = inputs[u + 1];
            if (next) next.focus(); else input.blur();
          });
          inputs.push(input);
          var gap = K.h('span', { 'class': 'eb-typein-gap' }, [input]);
          if (results) K.mark(gap, !!results[u]);
          kids.push(gap);
          // text after the last gap keeps any extra {{}} literally (cannot happen in valid data)
          kids.push(g === accs.length - 1 ? parts.slice(g + 1).join('{{}}') : parts[g + 1]);
        });
        var line = K.h('p', { 'class': 'eb-t-q' }, kids);
        wrap.appendChild(K.item(K.label(activity, i), [K.h('div', { 'class': 'eb-t-body' }, [line])]));
      });
      el.appendChild(wrap);
    }
  };

  EB.activityTypes.typein = T;
  if (typeof module !== 'undefined') module.exports = T;
})(typeof window !== 'undefined' ? window : globalThis);
