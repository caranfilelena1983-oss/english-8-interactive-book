/* Activity type "correct" — find the mistakes in each sentence and type the corrections.
 * Item: { text, errors: [{ wrong, accept: [...], nth? }] }  (wrong is a substring of text; the k-th
 *   error with the same wrong text maps to its k-th occurrence, or to occurrence nth when given).
 * Units = errors across all items in order (item 0's errors, then item 1's …).
 * State: { picks: { item, start, end, value }[] }  start/end = INCLUSIVE word-token indices.
 * An error is correct when a pick in its item covers exactly the words of `wrong` (normalized text)
 * and EB.answers.accepts(value, accept) — or when the pick is a little larger than the mistake
 * ("football team" for "football") and the extra words before/after it are repeated unchanged at
 * the start/end of the value ("basketball team"): the rest of the value is then checked against
 * accept. A larger pick never counts if it also covers another mistake of the sentence.
 * alts (optional): [{ span, accept }] — other corrections that replace a longer phrase, e.g. one
 *   that deletes a word ("will is" -> "is") or joins two words ("three day’s" -> "three-day").
 *   span is text of the sentence that contains the error's own words; a pick covering exactly an
 *   occurrence of span that contains the error, with a value in that alt's accept, also fixes the
 *   error. An alt occurrence that would also cover another mistake never counts. The key and Show
 *   answers still use accept[0] on the error's own words.
 * UI: tap a word (tap a neighbour to extend the phrase), type the correction in the popover
 * (Enter/OK confirms, Esc cancels); tap a correction to edit it. Tapping anywhere else (Check,
 * another word, outside the list) keeps what was typed (leaveAction); only Esc discards it.
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  EB.activityTypes = EB.activityTypes || {};
  var K = EB.typeKit;
  var WORD = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;

  // A plural possessive keeps its apostrophe (Bills’, parents') unless the word is a quoted one
  // (‘Yes’). Same rules as tokens() in tools/build_answer_key.py.
  function tokenize(text) {
    var out = [], m, s = String(text || '');
    WORD.lastIndex = 0;
    while ((m = WORD.exec(s))) {
      var e = m.index + m[0].length;
      if (/[sS]$/.test(m[0]) && (s.charAt(e) === '’' || s.charAt(e) === "'") &&
          !/[\p{L}\p{N}]/u.test(s.charAt(e + 1)) &&
          !(m.index > 0 && (s.charAt(m.index - 1) === '‘' || s.charAt(m.index - 1) === "'"))) e += 1;
      out.push({ w: s.slice(m.index, e), s: m.index, e: e });
      WORD.lastIndex = e;
    }
    return out;
  }

  function picks(state) {
    return state && Array.isArray(state.picks) ? state.picks.filter(function (p) {
      return p && typeof p === 'object';   // corrupted storage: skip junk entries
    }).map(function (p) {
      return { item: p.item, start: p.start, end: p.end, value: p.value == null ? '' : String(p.value) };
    }) : [];
  }

  var warned = {};

  // Token-aligned occurrences of `wrong` in toks: [{ start, end }] (normalized word comparison).
  function occurrences(toks, wrong) {
    var norm = EB.answers.normalize;
    var want = tokenize(wrong).map(function (t) { return norm(t.w); }), out = [];
    if (!want.length) return out;
    for (var k = 0; k + want.length <= toks.length; k++) {
      var ok = true;
      for (var j = 0; j < want.length && ok; j++) ok = norm(toks[k + j].w) === want[j];
      if (ok) out.push({ start: k, end: k + want.length - 1 });
    }
    return out;
  }

  // One entry per unit, in order: { item, err, span: {start, end} | null }.
  // The k-th error of an item with a given (normalized) wrong text maps to its k-th occurrence.
  function units(activity) {
    var out = [];
    K.items(activity).forEach(function (it, i) {
      var toks = tokenize(it.text), seen = {};
      (it.errors || []).forEach(function (err) {
        var key = EB.answers.normalize(err.wrong);
        var nth = seen[key] = (seen[key] || 0) + 1;
        if (typeof err.nth === 'number' && err.nth >= 1 && Math.floor(err.nth) === err.nth) nth = err.nth;
        var span = occurrences(toks, err.wrong)[nth - 1] || null;
        if (!span) {
          var id = (activity && activity.id) || '(no id)';
          if (!warned[id] && root.console) {
            warned[id] = true;
            root.console.warn('correct: "' + err.wrong + '" not found in item ' + (i + 1) + ' of activity ' + id);
          }
        }
        var alts = [];
        if (span && Array.isArray(err.alts)) {
          err.alts.forEach(function (a) {
            if (!a || !Array.isArray(a.accept) || !a.accept.length) return;
            occurrences(toks, a.span).forEach(function (o) {
              if (o.start <= span.start && o.end >= span.end) alts.push({ start: o.start, end: o.end, accept: a.accept });
            });
          });
        }
        out.push({ item: i, err: err, span: span, toks: toks, alts: alts });
      });
    });
    return out;
  }

  function phrase(text, toks, p) {
    if (!(p.start >= 0 && p.end >= p.start && p.end < toks.length)) return null;
    return String(text).slice(toks[p.start].s, toks[p.end].e);
  }

  // A pick fixes a unit when it covers the unit's span and its value is accepted: exactly, or a
  // larger pick whose extra words are repeated unchanged (see the header). us = all units.
  function pickFixes(u, p, us) {
    var r = u.span;
    if (!r || p.item !== u.item) return false;
    if (p.start === r.start && p.end === r.end) return EB.answers.accepts(p.value, u.err.accept);
    if (!(p.start <= r.start && p.end >= r.end) || p.end >= u.toks.length) return false;
    for (var k = 0; k < (us || []).length; k++) {
      var o = us[k];
      if (o !== u && o.item === u.item && o.span && o.span.start <= p.end && o.span.end >= p.start) return false;
    }
    for (var x = 0; x < (u.alts || []).length; x++) {
      var alt = u.alts[x];
      if (p.start === alt.start && p.end === alt.end && EB.answers.accepts(p.value, alt.accept)) return true;
    }
    var norm = EB.answers.normalize, value = String(p.value || ''), vt = tokenize(value);
    var pre = r.start - p.start, suf = p.end - r.end;
    if (vt.length < pre + suf + 1) return false;
    for (var a = 0; a < pre; a++) if (norm(vt[a].w) !== norm(u.toks[p.start + a].w)) return false;
    for (var b = 0; b < suf; b++) if (norm(vt[vt.length - suf + b].w) !== norm(u.toks[r.end + 1 + b].w)) return false;
    return EB.answers.accepts(value.slice(vt[pre].s, vt[vt.length - suf - 1].e), u.err.accept);
  }

  // What a tap outside the open popover does: keep typed text, close an empty one.
  function leaveAction(sel, value) {
    if (!sel) return null;
    return String(value == null ? '' : value).trim() ? 'commit' : 'close';
  }

  var T = {
    scorable: true,
    tokenize: tokenize,
    leaveAction: leaveAction,

    initialState: function () { return { picks: [] }; },

    score: function (activity, state) {
      var ps = picks(state), us = units(activity);
      return us.map(function (u) { return ps.some(function (p) { return pickFixes(u, p, us); }); });
    },

    reveal: function (activity, state, i) {
      var ps = picks(state), u = units(activity)[i];
      var r = u && u.span;
      if (!r || !(u.err.accept && u.err.accept.length)) return { picks: ps };
      ps = ps.filter(function (p) { return !(p.item === u.item && p.start <= r.end && p.end >= r.start); });
      ps.push({ item: u.item, start: r.start, end: r.end, value: String(u.err.accept[0]) });
      return { picks: ps };
    },

    clearWrong: function (activity, state, results) {
      var us = units(activity);
      return { picks: picks(state).filter(function (p) {
        return us.some(function (u, k) { return results && results[k] && pickFixes(u, p, us); });
      }) };
    },

    render: function (el, activity, state, onChange, view) {
      var results = view && view.results;
      var ps = picks(state);
      var us = units(activity);
      var sel = null;               // { item, start, end, edit: pickIndex|-1 }
      var lines = [];
      var wrap = K.h('div', { 'class': 'eb-t-list eb-correct' });
      var input = K.h('input', {
        type: 'text', 'class': 'eb-cr-input', 'aria-label': 'Correction',
        autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done'
      });
      var okBtn = K.h('button', { type: 'button', 'class': 'eb-cr-ok', text: 'OK' });
      var delBtn = K.h('button', { type: 'button', 'class': 'eb-cr-del', text: 'Remove' });
      var pop = K.h('div', { 'class': 'eb-cr-pop', role: 'dialog', 'aria-label': 'Type the correction', hidden: true },
        [input, okBtn, delBtn]);
      wrap.appendChild(pop);

      K.items(activity).forEach(function (it, i) {
        var line = K.h('p', { 'class': 'eb-t-q eb-cr-line' });
        lines.push(line);
        wrap.insertBefore(K.item(K.label(activity, i), [K.h('div', { 'class': 'eb-t-body' }, [line])]), pop);
      });
      el.appendChild(wrap);

      function drawLine(i) {
        var it = K.items(activity)[i], text = String(it.text || ''), toks = tokenize(text);
        var line = lines[i], pos = 0, k = 0;
        line.textContent = '';
        var mine = [];
        ps.forEach(function (p, n) { if (p.item === i) mine.push(n); });
        while (k < toks.length) {
          var n = -1;
          for (var q = 0; q < mine.length; q++) if (ps[mine[q]].start === k && phrase(text, toks, ps[mine[q]]) !== null) n = mine[q];
          var stop = n >= 0 ? ps[n].end : k;
          line.appendChild(document.createTextNode(text.slice(pos, toks[k].s)));
          var orig = text.slice(toks[k].s, toks[stop].e);
          if (n >= 0) line.appendChild(pickEl(n, orig));
          else line.appendChild(wordEl(i, k, orig));
          pos = toks[stop].e;
          k = stop + 1;
        }
        line.appendChild(document.createTextNode(text.slice(pos)));
        if (results) markLine(i, line);
      }

      function wordEl(i, k, w) {
        var on = sel && sel.item === i && sel.edit < 0 && k >= sel.start && k <= sel.end;
        var b = K.h('button', { type: 'button', 'class': 'eb-cr-word' + (on ? ' is-sel' : ''), 'data-k': k, text: w, disabled: !!results });
        b.addEventListener('click', function () { tapWord(i, k); });
        return b;
      }

      function pickEl(n, orig) {
        var p = ps[n];
        var b = K.h('button', {
          type: 'button', 'class': 'eb-cr-pick' + (sel && sel.edit === n ? ' is-sel' : ''), disabled: !!results,
          'data-k': p.start, 'data-n': n,
          'aria-label': orig + ' corrected to ' + p.value
        }, [K.h('s', { 'class': 'eb-cr-old', text: orig }), ' ', K.h('span', { 'class': 'eb-cr-new', text: p.value })]);
        b.addEventListener('click', function () {
          if (sel && sel.edit !== n) {
            leave();
            n = ps.indexOf(p);
            if (n < 0) return;   // the committed correction replaced this one
          }
          openPop({ item: p.item, start: p.start, end: p.end, edit: n }, p.value);
        });
        return b;
      }

      function markLine(i, line) {
        var els = line.querySelectorAll('.eb-cr-pick'), wrongPicks = 0;
        for (var x = 0; x < els.length; x++) {
          var p = ps[+els[x].getAttribute('data-n')];
          var ok = us.some(function (u, k) { return results[k] && pickFixes(u, p, us); });
          if (!ok) wrongPicks++;
          K.mark(els[x], ok);
        }
        var missed = us.filter(function (u, k) { return u.item === i && !results[k]; }).length;
        if (missed > wrongPicks) {     // some mistakes have no (wrong) correction to mark
          var m = K.h('span', { 'class': 'eb-cr-missed', title: 'A mistake was not corrected' });
          line.appendChild(m);
          K.mark(m, false);
        }
      }

      function tapWord(i, k) {
        if (sel && sel.item === i && sel.edit < 0 && (k === sel.start - 1 || k === sel.end + 1)) {
          openPop({ item: i, start: Math.min(k, sel.start), end: Math.max(k, sel.end), edit: -1 }, input.value);
        } else if (sel && sel.item === i && sel.edit < 0 && sel.start === k && sel.end === k) {
          closePop();
        } else {
          var inside = sel && sel.item === i && k >= sel.start && k <= sel.end;
          if (!inside) leave();   // keep a correction typed for another phrase
          openPop({ item: i, start: k, end: k, edit: -1 }, '');
        }
      }

      // Leaving the popover without Esc: commit typed text, else just close (no refocus).
      function leave() {
        var act = leaveAction(sel, input.value);
        if (act === 'commit') commit(false);
        else if (act === 'close') closePop(false);
      }

      function openPop(s, value) {
        var prev = sel;
        sel = s;
        if (prev && prev.item !== s.item) drawLine(prev.item);
        drawLine(s.item);
        input.value = value;
        delBtn.hidden = s.edit < 0;
        pop.hidden = false;
        place();
        input.focus();
      }

      function place() {
        var all = lines[sel.item].querySelectorAll('.is-sel');
        var anchor = all.length ? all[all.length - 1] : lines[sel.item];
        var wr = wrap.getBoundingClientRect(), ar = anchor.getBoundingClientRect();
        var w = pop.offsetWidth;
        var left = Math.max(0, Math.min(ar.left - wr.left, wr.width - w));
        pop.style.left = left + 'px';
        pop.style.top = (ar.bottom - wr.top + 6) + 'px';
      }

      function closePop(refocus) {
        if (!sel) return;
        var i = sel.item, start = sel.start, hadFocus = pop.contains(document.activeElement);
        sel = null;
        pop.hidden = true;
        drawLine(i);
        var back = lines[i].querySelector('[data-k="' + start + '"]');
        if (refocus !== false && hadFocus && back) back.focus();
      }

      function commit(refocus) {
        if (!sel) return;
        var v = input.value.trim(), s = sel;
        if (!v && s.edit < 0) { closePop(refocus); return; }
        ps = ps.filter(function (p, n) {
          return n !== s.edit && !(p.item === s.item && p.start <= s.end && p.end >= s.start);
        });
        if (v) ps.push({ item: s.item, start: s.start, end: s.end, value: v });
        closePop(refocus);
        onChange({ picks: ps.map(function (p) { return { item: p.item, start: p.start, end: p.end, value: p.value }; }) });
      }

      function remove() { input.value = ''; commit(); }

      okBtn.addEventListener('click', function () { commit(); });
      delBtn.addEventListener('click', remove);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
      });
      // Esc closes the popover before the shell's own Esc handler (capture on document) closes the window.
      function onEsc(e) {
        if ((e.key === 'Escape' || e.key === 'Esc') && sel) {
          e.preventDefault();
          e.stopImmediatePropagation();
          closePop();
        }
      }
      function onDocDown(e) {
        if (sel && !pop.contains(e.target) && !(e.target.closest && e.target.closest('.eb-cr-word, .eb-cr-pick'))) leave();
      }
      function onResize() { if (sel) place(); }
      root.addEventListener('keydown', onEsc, true);
      document.addEventListener('pointerdown', onDocDown, true);
      root.addEventListener('resize', onResize);

      lines.forEach(function (l, i) { drawLine(i); });
      return function () {
        root.removeEventListener('keydown', onEsc, true);
        document.removeEventListener('pointerdown', onDocDown, true);
        root.removeEventListener('resize', onResize);
      };
    }
  };

  EB.activityTypes.correct = T;
  if (typeof module !== 'undefined') module.exports = T;
})(typeof window !== 'undefined' ? window : globalThis);
