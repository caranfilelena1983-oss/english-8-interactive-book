/* EB.typeKit — tiny helpers shared by every activity type in this folder (no type logic here).
 *   h(tag, attrs, kids)   build an element; attrs.text sets textContent; boolean true => empty attr
 *   list(state, key, n, fill)  copy of state[key] as an array of length n (missing => fill)
 *   items(activity)       activity.items or []
 *   label(activity, i)    item label as printed: "1", "2"… or "a", "b"… when activity.numbering
 *                         is "letters"
 *   item(n, kids)         numbered item row: <div class="eb-t-item"><span class="eb-t-n">n.</span>…</div>
 *   mark(el, ok)          EB.activities.mark when the shell is loaded (no-op otherwise)
 *   ownCaptureLost(drag, e, el)  true when a lostpointercapture event e ends the drag: same pointer
 *                         and fired at el itself (the event bubbles from children that lose an
 *                         implicit touch capture, which must not cancel the drag)
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  EB.activityTypes = EB.activityTypes || {};

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    for (var k in attrs || {}) {
      var v = attrs[k];
      if (v === false || v == null) continue;
      if (k === 'text') el.textContent = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    (kids || []).forEach(function (c) {
      if (c == null) return;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }

  function list(state, key, n, fill) {
    var src = state && Array.isArray(state[key]) ? state[key] : [];
    var out = [];
    for (var i = 0; i < n; i++) out.push(src[i] === undefined ? fill : src[i]);
    return out;
  }

  function items(activity) {
    return activity && Array.isArray(activity.items) ? activity.items : [];
  }

  var LETTERS = 'abcdefghijklmnopqrstuvwxyz';
  function label(activity, i) {
    return activity && activity.numbering === 'letters' && i >= 0 && i < LETTERS.length
      ? LETTERS.charAt(i) : String(i + 1);
  }

  function item(n, kids) {
    return h('div', { 'class': 'eb-t-item' }, [h('span', { 'class': 'eb-t-n', text: n + '.' })].concat(kids));
  }

  function mark(el, ok) {
    if (EB.activities && EB.activities.mark) EB.activities.mark(el, ok);
  }

  function ownCaptureLost(drag, e, el) {
    return !!drag && !!e && e.pointerId === drag.id && e.target === el;
  }

  EB.typeKit = { h: h, list: list, items: items, label: label, item: item, mark: mark, ownCaptureLost: ownCaptureLost };
  if (typeof module !== 'undefined') module.exports = EB.typeKit;
})(typeof window !== 'undefined' ? window : globalThis);
