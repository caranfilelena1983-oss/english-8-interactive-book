/* EB.answersPanel — the right-side "Answers" panel opened by the 🔑 (key) page icon.
 *
 * PUBLIC API
 *   EB.answersPanel.show(activityId, opener?)  open the panel for that activity (replaces the
 *                                              content if it is already open); focus moves into
 *                                              the panel and returns to opener on close
 *   EB.answersPanel.close()
 *   EB.answersPanel.isOpen() -> boolean
 *   EB.answersPanel.current() -> activityId | null
 *   EB.answersPanel.rows(activity) -> row[]    PURE (no DOM). One row per answer line:
 *       { label, prompt?, note?, answer, parts?, also?, explain? }
 *       label   item number ("1", "2"…, or "a", "b"… when activity.numbering is "letters";
 *               "" for a continuation line)
 *               match: one row per left item, answer "left → c) right" (right column is
 *               always lettered); the activity's explain goes on the last row
 *               multi: answer "a) x, d) y" (every correct option); order: the pieces joined in
 *               the answer order (join "\n" => one per line); sort: one unlabelled row per
 *               column "Column: w1, w2", the activity's explain on the last row
 *       prompt  question / task text shown muted above the answer (single, multi, open)
 *       note    small caption above the answer ("Sample answer" for open)
 *       answer  the answer as plain text
 *       parts   the same answer split for highlighting: [{text} | {mark, n?}] (typein, dragfill, choice: the [option] is the mark)
 *       also    other accepted forms (typein, "gap N: form" for a multi-gap item; correct: accept[1..] then each alt as "span → value";
 *               choice: the gap's accept options other than the
 *               answer, as "gap N: option" when the item has several gaps)
 *       explain short English explanation
 *   EB.answersPanel.heading(activity) -> { exercise: "Exercise 5", instruction }   PURE
 *
 * The panel is non-modal: the book stays usable (←/→ still flip pages). It lives inside the
 * reader stage (#eb-stage) under the bars; z-index 8 (above nav arrows/fab, below drawer and
 * activity window). All content is set with textContent.
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};

  var LETTERS = 'abcdefghij';
  var ANIM_MS = 250;

  /* ======================= pure helpers (no DOM) ======================= */

  function str(v) { return v == null ? '' : String(v); }

  var ITEM_LETTERS = 'abcdefghijklmnopqrstuvwxyz';
  function label(activity, i) {
    return activity && activity.numbering === 'letters' && i < ITEM_LETTERS.length
      ? ITEM_LETTERS.charAt(i) : String(i + 1);
  }

  function withExtras(row, src) {
    if (src && src.explain) row.explain = str(src.explain);
    return row;
  }

  function joinParts(parts) {
    return parts.map(function (p) { return p.mark != null ? p.mark : p.text; }).join('');
  }

  function rowsSingle(activity) {
    return (activity.items || []).map(function (it, i) {
      var opts = it.options || [];
      var k = Number(it.answer);
      var ok = k >= 0 && k < opts.length && Math.floor(k) === k;
      return withExtras({
        label: label(activity, i),
        prompt: str(it.q),
        answer: ok ? LETTERS.charAt(k) + ') ' + str(opts[k]) : ''
      }, it);
    });
  }

  // typein: every gap filled with its first form; other forms in also ("gap N: form" when the
  // item has several gaps). A single-gap item uses accept, a multi-gap item accepts[g].
  function rowsTypein(activity) {
    return (activity.items || []).map(function (it, i) {
      var accs = Array.isArray(it.accepts) ? it.accepts.map(function (x) { return x || []; }) : [it.accept || []];
      var pieces = str(it.prompt).split('{{}}');
      var parts = [], also = [];
      if (pieces.length < 2) {
        var only = pieces[0] ? pieces[0].replace(/\s*$/, ' ') : '';
        pieces = [only, ''];
      }
      accs.forEach(function (acc, g) {
        if (pieces[g]) parts.push({ text: pieces[g] });
        parts.push({ mark: acc.length ? str(acc[0]) : '…' });
        acc.slice(1).forEach(function (v) { also.push((accs.length > 1 ? 'gap ' + (g + 1) + ': ' : '') + str(v)); });
      });
      var tail = pieces.slice(accs.length).join('{{}}');
      if (tail) parts.push({ text: tail });
      var row = { label: label(activity, i), answer: joinParts(parts), parts: parts };
      if (also.length) row.also = also;
      return withExtras(row, it);
    });
  }

  function rowsDragfill(activity) {
    var answers = activity.answers || [];
    var parts = [];
    str(activity.text).split(/\{\{(\d+)\}\}/).forEach(function (piece, k) {
      if (k % 2 === 0) { if (piece) parts.push({ text: piece }); return; }
      var i = +piece;
      parts.push({ mark: answers[i] != null ? str(answers[i]) : '…', n: i + 1 });
    });
    if (!parts.length) return [];
    return [withExtras({ label: '', answer: joinParts(parts), parts: parts }, activity)];
  }

  function rowsCorrect(activity) {
    var out = [];
    (activity.items || []).forEach(function (it, i) {
      var errors = it.errors || [];
      if (!errors.length) { out.push(withExtras({ label: label(activity, i), answer: 'No mistake' }, it)); return; }
      errors.forEach(function (er, j) {
        var accept = er.accept || [];
        var row = { label: j === 0 ? label(activity, i) : '', answer: str(er.wrong) + ' → ' + (accept.length ? str(accept[0]) : '…') };
        var also = accept.slice(1).map(str);
        (er.alts || []).forEach(function (a) {
          (a && a.accept || []).forEach(function (v) { also.push(str(a.span) + ' → ' + str(v)); });
        });
        if (also.length) row.also = also;
        out.push(j === errors.length - 1 ? withExtras(row, it) : row);
      });
    });
    return out;
  }

  function rowsOpen(activity) {
    return (activity.items || []).map(function (it, i) {
      return withExtras({ label: label(activity, i), prompt: str(it.prompt), note: 'Sample answer', answer: str(it.sample) }, it);
    });
  }

  // match: "left → c) right" per left item; the activity's explain goes on the last row.
  function rowsMatch(activity) {
    var left = activity.left || [], right = activity.right || [], ans = activity.answers || [];
    return left.map(function (w, i) {
      var k = ans[i];
      var ok = typeof k === 'number' && k >= 0 && k < right.length && k < ITEM_LETTERS.length && Math.floor(k) === k;
      var row = { label: label(activity, i), answer: str(w) + ' → ' + (ok ? ITEM_LETTERS.charAt(k) + ') ' + str(right[k]) : '…') };
      return i === left.length - 1 ? withExtras(row, activity) : row;
    });
  }

  // choice: the sentence with each gap filled by its correct option, shown as [option].
  function rowsChoice(activity) {
    return (activity.items || []).map(function (it, i) {
      var gaps = it.gaps || [], parts = [];
      str(it.text).split(/\{\{(\d+)\}\}/).forEach(function (piece, k) {
        if (k % 2 === 0) { if (piece) parts.push({ text: piece }); return; }
        var gp = gaps[+piece] || {}, opts = gp.options || [];
        var ok = typeof gp.answer === 'number' && gp.answer >= 0 && gp.answer < opts.length && Math.floor(gp.answer) === gp.answer;
        parts.push({ mark: '[' + (ok ? str(opts[gp.answer]) : '…') + ']' });
      });
      var also = [];
      gaps.forEach(function (gp, g) {
        var opts = gp.options || [];
        (Array.isArray(gp.accept) ? gp.accept : []).forEach(function (k, n, all) {
          if (!isIndex(k, opts.length) || k === gp.answer || all.indexOf(k) !== n) return;
          also.push((gaps.length > 1 ? 'gap ' + (g + 1) + ': ' : '') + str(opts[k]));
        });
      });
      var row = { label: label(activity, i), answer: joinParts(parts), parts: parts };
      if (also.length) row.also = also;
      return withExtras(row, it);
    });
  }

  function isIndex(k, n) { return typeof k === 'number' && k >= 0 && k < n && Math.floor(k) === k; }

  // multi: question as prompt, every correct option "a) x, d) y" (in option order).
  function rowsMulti(activity) {
    return (activity.items || []).map(function (it, i) {
      var opts = it.options || [];
      var ks = (it.answers || []).filter(function (k, n, all) {
        return isIndex(k, opts.length) && k < ITEM_LETTERS.length && all.indexOf(k) === n;
      }).sort(function (a, b) { return a - b; });
      return withExtras({
        label: label(activity, i),
        prompt: str(it.q),
        answer: ks.length ? ks.map(function (k) { return ITEM_LETTERS.charAt(k) + ') ' + str(opts[k]); }).join(', ') : '…'
      }, it);
    });
  }

  // order: the pieces joined in the answer order (join " " by default; "\n" gives one per line).
  function rowsOrder(activity) {
    return (activity.items || []).map(function (it, i) {
      var pieces = it.pieces || [], ans = it.answer || [];
      var ok = ans.length === pieces.length && ans.every(function (k) { return isIndex(k, pieces.length); });
      var join = typeof it.join === 'string' ? it.join : ' ';
      return withExtras({
        label: label(activity, i),
        answer: ok ? ans.map(function (k) { return str(pieces[k]); }).join(join) : '…'
      }, it);
    });
  }

  // sort: one row per column "Column: w1, w2"; the activity's explain goes on the last row.
  function rowsSort(activity) {
    var cols = activity.columns || [], words = activity.words || [], ans = activity.answers || [];
    return cols.map(function (name, c) {
      var mine = words.filter(function (w, i) { return ans[i] === c; }).map(str);
      var row = { label: '', answer: str(name) + ': ' + (mine.length ? mine.join(', ') : '—') };
      return c === cols.length - 1 ? withExtras(row, activity) : row;
    });
  }

  var BY_TYPE = {
    single: rowsSingle, typein: rowsTypein, dragfill: rowsDragfill, correct: rowsCorrect, open: rowsOpen,
    match: rowsMatch, choice: rowsChoice, multi: rowsMulti, order: rowsOrder, sort: rowsSort
  };

  function rows(activity) {
    if (!activity || !BY_TYPE[activity.type]) return [];
    try { return BY_TYPE[activity.type](activity); } catch (e) { return []; }
  }

  // exLabel ("7b") wins over the numeric ex (kept in step with EB.activities.helpers.exText).
  function exText(a) {
    if (a.exLabel != null && String(a.exLabel) !== '') return String(a.exLabel);
    return a.ex != null && a.ex !== '' ? String(a.ex) : '';
  }

  function heading(activity) {
    activity = activity || {};
    return {
      exercise: exText(activity) ? 'Exercise ' + exText(activity) : '',
      instruction: str(activity.instruction)
    };
  }

  // Esc closes the panel only if it is open, no other handler took the key (the activity shell
  // and contents drawer call preventDefault), and no modal window is open — independent of
  // listener order, so one Esc never closes two layers.
  function escCloses(e, panelOpen, modalOpen) {
    return !!(e && e.key === 'Escape' && !e.defaultPrevented && panelOpen && !modalOpen);
  }

  /* ======================= DOM ======================= */

  var ui = null;
  var openId = null;
  var opener = null;
  var hideTimer = null;

  function findActivity(id) {
    var lessons = (root.BOOK && root.BOOK.lessons) || {};
    for (var k in lessons) {
      var acts = (lessons[k] && lessons[k].activities) || [];
      for (var i = 0; i < acts.length; i++) if (acts[i] && acts[i].id === id) return acts[i];
    }
    return null;
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function reducedMotion() {
    return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function build() {
    if (ui) return ui;
    var host = document.getElementById('eb-stage') || document.body;
    var panel = el('aside', 'eb-ans');
    panel.id = 'eb-ans';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'false');
    panel.setAttribute('aria-labelledby', 'eb-ans-title');
    panel.setAttribute('data-eb-nogesture', '');
    panel.hidden = true;

    var head = el('div', 'eb-ans-head');
    var title = el('h2', 'eb-ans-title');
    title.id = 'eb-ans-title';
    title.tabIndex = -1;
    var titleText = el('span', '', 'Answers');
    var ex = el('span', 'eb-ans-ex');
    var NSK = 'http://www.w3.org/2000/svg';
    var key = document.createElementNS(NSK, 'svg');   // same key as the page icon
    key.setAttribute('viewBox', '0 0 24 24');
    key.setAttribute('aria-hidden', 'true');
    key.setAttribute('class', 'eb-ans-key');
    ['M8 9.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z', 'M7.4 14h.01', 'M11.2 10.8 19.5 2.5', 'm16.5 5.5 2.5 2.5', 'm14 8 2 2']
      .forEach(function (d) { var p = document.createElementNS(NSK, 'path'); p.setAttribute('d', d); key.appendChild(p); });
    title.appendChild(key);
    title.appendChild(titleText);
    title.appendChild(ex);
    var close = el('button', 'eb-btn eb-ans-close');
    close.type = 'button';
    close.title = 'Close answers';
    close.setAttribute('aria-label', 'Close answers');
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS(NS, 'path');
    path.setAttribute('d', 'm6 6 12 12M18 6 6 18');
    svg.appendChild(path);
    close.appendChild(svg);
    close.addEventListener('click', function () { hide(true); });
    head.appendChild(title);
    head.appendChild(close);

    var body = el('div', 'eb-ans-body');
    panel.appendChild(head);
    panel.appendChild(body);
    // Taps inside the panel must not start the reader's swipe/pan.
    panel.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    host.appendChild(panel);

    document.addEventListener('keydown', function (e) {
      if (!escCloses(e, !!openId, document.body.classList.contains('eb-modal-open'))) return;
      e.preventDefault();
      hide(true);
    });

    ui = { panel: panel, title: title, ex: ex, body: body, close: close };
    return ui;
  }

  function renderAnswer(row) {
    var a = el('p', 'eb-ans-a');
    if (row.parts) {
      row.parts.forEach(function (p) {
        if (p.mark == null) { a.appendChild(document.createTextNode(p.text)); return; }
        var m = el('mark', 'eb-ans-mark');
        if (p.n != null) {
          var n = el('span', 'eb-ans-gap', String(p.n));
          n.setAttribute('aria-label', 'gap ' + p.n + ':');
          m.appendChild(n);
        }
        m.appendChild(document.createTextNode(p.mark));
        a.appendChild(m);
      });
    } else {
      a.textContent = row.answer || '—';
    }
    return a;
  }

  function render(activity) {
    var u = build();
    var hd = heading(activity);
    u.ex.textContent = hd.exercise;
    u.ex.hidden = !hd.exercise;
    u.body.textContent = '';
    if (hd.instruction) u.body.appendChild(el('p', 'eb-ans-instr', hd.instruction));

    var list = rows(activity);
    if (!list.length) {
      u.body.appendChild(el('p', 'eb-ans-empty', 'Answers for this exercise are not available yet.'));
      return;
    }
    var ol = el('ol', 'eb-ans-list' + (activity && activity.type === 'dragfill' ? ' is-text' : ''));
    list.forEach(function (row) {
      var li = el('li', 'eb-ans-row' + (row.label ? '' : ' is-cont'));
      var num = el('span', 'eb-ans-n', row.label);
      num.setAttribute('aria-hidden', row.label ? 'false' : 'true');
      li.appendChild(num);
      var box = el('div', 'eb-ans-item');
      if (row.prompt) box.appendChild(el('p', 'eb-ans-q', row.prompt));
      if (row.note) box.appendChild(el('p', 'eb-ans-note', row.note));
      box.appendChild(renderAnswer(row));
      if (row.also && row.also.length) box.appendChild(el('p', 'eb-ans-also', 'Also accepted: ' + row.also.join(', ')));
      if (row.explain) box.appendChild(el('p', 'eb-ans-explain', row.explain));
      li.appendChild(box);
      ol.appendChild(li);
    });
    u.body.appendChild(ol);
  }

  // Every opener button carries aria-controls="eb-ans" and data-activity (icons are rebuilt per view).
  function syncExpanded() {
    var btns = document.querySelectorAll('[aria-controls="eb-ans"]');
    for (var i = 0; i < btns.length; i++) {
      var on = !!openId && btns[i].getAttribute('data-activity') === openId;
      btns[i].setAttribute('aria-expanded', on ? 'true' : 'false');
    }
  }

  function show(activityId, from) {
    if (typeof document === 'undefined') return false;
    var u = build();
    var activity = findActivity(activityId);
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    opener = from || (document.activeElement !== document.body ? document.activeElement : null);
    openId = activityId;
    syncExpanded();
    render(activity);
    u.body.scrollTop = 0;
    if (u.panel.hidden) {
      u.panel.hidden = false;
      void u.panel.offsetWidth;            // start the slide from off-screen
    }
    u.panel.classList.add('is-open');
    u.title.focus({ preventScroll: true });
    // a hosting site may count which keys are opened (see EB.track in activities/shell.js)
    try { if (activity && typeof EB.track === 'function') EB.track('key', activityId, null); } catch (e) { /* ignore */ }
    return !!activity;
  }

  function hide(restoreFocus) {
    if (!ui || !openId) return;
    openId = null;
    ui.panel.classList.remove('is-open');
    var back = opener;
    opener = null;
    syncExpanded();
    hideTimer = setTimeout(function () { hideTimer = null; if (!openId) ui.panel.hidden = true; }, reducedMotion() ? 0 : ANIM_MS);
    if (restoreFocus !== false && back && back.focus && document.contains(back)) back.focus();
  }

  var api = {
    show: show,
    close: function () { hide(true); },
    isOpen: function () { return !!openId; },
    current: function () { return openId; },
    rows: rows,
    heading: heading,
    escCloses: escCloses
  };
  EB.answersPanel = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
