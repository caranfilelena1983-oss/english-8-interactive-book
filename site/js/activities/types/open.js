/* Activity type "open" — free answers, never auto-checked.
 * Item: { prompt, sample }.  Unit = item (score values are ignored; length = items).
 * State: { notes: string[], shown: boolean[] }  shown[i] => the sample answer box is visible.
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  EB.activityTypes = EB.activityTypes || {};
  var K = EB.typeKit;

  function norm(activity, state) {
    var n = K.items(activity).length;
    return { notes: K.list(state, 'notes', n, ''), shown: K.list(state, 'shown', n, false) };
  }

  function autosize(ta) {
    ta.style.height = 'auto';
    ta.style.height = ta.scrollHeight + 2 + 'px';
  }

  var T = {
    scorable: false,

    initialState: function (activity) { return norm(activity, {}); },

    score: function (activity) {
      return K.items(activity).map(function () { return false; });
    },

    reveal: function (activity, state, i) {
      var s = norm(activity, state);
      if (i >= 0 && i < s.shown.length) s.shown[i] = true;
      return s;
    },

    clearWrong: function (activity, state) { return state; },

    render: function (el, activity, state, onChange) {
      var s = norm(activity, state);
      var areas = [];
      var wrap = K.h('div', { 'class': 'eb-t-list eb-open' });

      K.items(activity).forEach(function (it, i) {
        var ta = K.h('textarea', {
          'class': 'eb-open-text', rows: '2', 'aria-label': 'Your answer ' + K.label(activity, i),
          placeholder: 'Write your answer…'
        });
        ta.value = s.notes[i];
        ta.addEventListener('input', function () {
          s.notes[i] = ta.value;
          autosize(ta);
          onChange({ notes: s.notes.slice(), shown: s.shown.slice() });
        });
        areas.push(ta);
        var kids = [K.h('p', { 'class': 'eb-t-q', text: it.prompt || '' }), ta];
        if (s.shown[i] && it.sample) {
          kids.push(K.h('div', { 'class': 'eb-open-sample' }, [
            K.h('span', { 'class': 'eb-open-sample-label', text: 'Sample answer' }),
            K.h('p', { text: it.sample })
          ]));
        }
        wrap.appendChild(K.item(K.label(activity, i), [K.h('div', { 'class': 'eb-t-body' }, kids)]));
      });
      el.appendChild(wrap);

      // Size after insertion (scrollHeight is 0 while detached) and when the window resizes.
      function sizeAll() { areas.forEach(autosize); }
      sizeAll();
      var raf = root.requestAnimationFrame ? root.requestAnimationFrame(sizeAll) : 0;
      root.addEventListener('resize', sizeAll);
      return function () {
        if (raf && root.cancelAnimationFrame) root.cancelAnimationFrame(raf);
        root.removeEventListener('resize', sizeAll);
      };
    }
  };

  EB.activityTypes.open = T;
  if (typeof module !== 'undefined') module.exports = T;
})(typeof window !== 'undefined' ? window : globalThis);
