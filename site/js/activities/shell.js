/* EB.activities — full-screen activity window, Check/feedback flow, and the type registry.
 *
 * PUBLIC API
 *   EB.activities.open(activityId) -> boolean   open (or switch the open window to) an activity
 *   EB.activities.close()                       close; focus returns to what had it before open
 *   EB.activities.isOpen() -> boolean
 *   EB.activities.mark(el, ok)                  optional helper for types: adds .eb-act-ok/.eb-act-bad
 *                                               and a ✓/✗ badge to el (EB.activities.unmark(el) undoes)
 *
 * TYPE REGISTRY CONTRACT — EB.activityTypes[activity.type] = {
 *   scorable: boolean,     false (e.g. "open") => footer shows only Show all answers + Start again.
 *   initialState(activity) -> state     OPTIONAL. Default {}. State is a plain JSON-able object owned
 *                                       by the type; it is saved at localStorage "eb8:act:<id>" as
 *                                       {rev, state} and handed back after reload, so it must survive
 *                                       JSON round-trip. rev is the activity's content version
 *                                       (tools/build_data.py activity_rev): saved state whose rev
 *                                       differs (or legacy state without one) is discarded silently
 *                                       and the activity starts blank. An untouched activity (and
 *                                       Start again) removes the key.
 *   render(el, activity, state, onChange, view) [-> cleanup()]
 *       Build the items into el (the shell empties el before every call). When the learner changes
 *       an answer, call onChange(newState) — the shell stores and saves it and shows Check; it does
 *       NOT re-render, so the type keeps its DOM (and focus) up to date itself.
 *       view = { results: boolean[] | null }. results is set right after Check (one per unit, as
 *       returned by score): mark each unit ✓/✗ (EB.activities.mark may help) and render units
 *       read-only; the learner presses Try again to edit. results is null at all other times.
 *       render may return a cleanup function; it is called before the next render and on close.
 *       The shell re-renders after: open, Check, Try again, Show next/all answers, Start again.
 *   score(activity, state) -> boolean[]   one entry per scorable unit, true = correct. Must accept
 *       blank/partial state ({} or missing fields). Non-scorable types still return one entry per
 *       unit (values ignored): its length tells Show all answers how many units to reveal.
 *   reveal(activity, state, unitIndex) -> state   new state with that unit's answer filled in.
 *   clearWrong(activity, state, results) -> state  new state keeping correct units, wrong ones blank.
 * }
 * Show next answer = reveal(first index where score() is false). Show all = reveal every index.
 * Elements needing pointer gestures (drag) may carry [data-eb-nogesture]; the whole window has it.
 *
 * ACTIVITY FLAGS (content)
 *   "interactive": false   key only: the activity is never opened in this window and is left out
 *                          of Previous/Next; the page shows no ✋ icon, the answers panel (🔑)
 *                          still lists it. Rule: interactive only for written exercises with an
 *                          objective answer (fill in, insert, choose, match, correct, order,
 *                          complete); speaking, discussion, personal/free writing => key only.
 *   "numbering": "letters" items are labelled a, b, c… (as printed) instead of 1, 2, 3…
 *
 * Opening the window pauses the floating audio player (EB.player.pause), closes the glossary
 * popover (EB.glossary.close) and shrinks the big timer widget to its chip (EB.timer.minimize()). Start again asks first when the learner has entered anything.
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  EB.activityTypes = EB.activityTypes || {};

  var ANIM_MS = 250;

  /* A site that hosts the book may want to know which activities are used: it defines
   * EB.track(kind, activityId, data) with kind "open" | "check" ({correct, total}) | "answers".
   * The book itself defines nothing and works the same without it. */
  function note(kind, data) {
    try {
      if (typeof EB.track === 'function' && cur && cur.entry) EB.track(kind, cur.entry.activity.id, data || null);
    } catch (e) { /* never in the learner's way */ }
  }

  /* ======================= pure helpers (no DOM) ======================= */

  function runCheck(type, activity, state) {
    try {
      var r = type.score(activity, state || {});
      if (!r || typeof r.length !== 'number') return [];
      return Array.prototype.map.call(r, Boolean);
    } catch (e) {
      return [];
    }
  }

  function runTryAgain(type, activity, state, results) {
    try {
      var next = type.clearWrong(activity, state || {}, results || []);
      return next === undefined ? state : next;
    } catch (e) {
      return state;
    }
  }

  function revealUnit(type, activity, state, i) {
    try {
      var next = type.reveal(activity, state || {}, i);
      return next === undefined ? state : next;
    } catch (e) {
      return state;
    }
  }

  function runShowNext(type, activity, state) {
    var i = runCheck(type, activity, state).indexOf(false);
    return i < 0 ? state : revealUnit(type, activity, state, i);
  }

  function runShowAll(type, activity, state) {
    var n = runCheck(type, activity, state).length;
    for (var i = 0; i < n; i++) state = revealUnit(type, activity, state, i);
    return state;
  }

  function summarize(results) {
    var correct = 0, total = results ? results.length : 0;
    for (var i = 0; i < total; i++) if (results[i]) correct++;
    return { correct: correct, total: total, allCorrect: total > 0 && correct === total };
  }

  function feedbackFor(summary) {
    return summary && summary.allCorrect
      ? { emoji: '🎉', message: 'Well done!' }
      : { emoji: '🤔', message: 'Oops! Try again.' };
  }

  // All activities of the book: lessons by (unit, lesson), then each lesson's array order.
  function orderActivities(lessons) {
    var list = [];
    Object.keys(lessons || {}).forEach(function (k) { list.push(lessons[k]); });
    list.sort(function (a, b) { return (a.unit - b.unit) || (a.lesson - b.lesson); });
    var out = [];
    list.forEach(function (lesson) {
      (lesson.activities || []).forEach(function (act) {
        if (act && act.interactive === false) return;   // key only
        out.push({ id: act.id, lessonId: lesson.id, activity: act });
      });
    });
    return out;
  }

  function neighbors(order, id) {
    for (var i = 0; i < order.length; i++) {
      if (order[i].id === id) {
        return { prev: i > 0 ? order[i - 1].id : null, next: i < order.length - 1 ? order[i + 1].id : null };
      }
    }
    return { prev: null, next: null };
  }

  function splitParagraphs(body) {
    return String(body || '').split(/\n[ \t]*\n/).map(function (p) { return p.trim(); })
      .filter(function (p) { return p; });
  }

  // Anything the learner typed or chose: a non-blank string, a number (an option / chip index)
  // or true (e.g. a shown sample), anywhere in the type's state.
  function hasInput(v) {
    if (v == null) return false;
    if (typeof v === 'string') return v.trim() !== '';
    if (typeof v === 'number') return isFinite(v);
    if (typeof v === 'boolean') return v;
    if (Array.isArray(v)) return v.some(hasInput);
    if (typeof v === 'object') return Object.keys(v).some(function (k) { return hasInput(v[k]); });
    return false;
  }

  // Header line "Unit 1 · Lesson 3 · p. 12"; a lesson's optional label (e.g. "Progress Test")
  // replaces "Lesson N" (the numeric lesson still orders the activities).
  function whereLabel(lesson, page) {
    var parts = [];
    if (lesson && lesson.unit) {
      parts.push('Unit ' + lesson.unit + ' · ' + (lesson.label ? String(lesson.label) : 'Lesson ' + lesson.lesson));
    }
    if (page != null) parts.push('p. ' + page);
    return parts.join(' · ');
  }

  // The exercise number as printed: the optional exLabel ("7b") wins over the numeric ex.
  function exText(a) {
    if (!a) return '';
    if (a.exLabel != null && String(a.exLabel) !== '') return String(a.exLabel);
    return a.ex != null && a.ex !== '' ? String(a.ex) : '';
  }

  // Saved answers carry the activity's content version (rev, set by the build). A state saved
  // for other content (a gap added, options changed…) would sit in the wrong places: drop it.
  function revOf(a) { return a && a.rev != null ? String(a.rev) : ''; }
  function packState(activity, state) { return { rev: revOf(activity), state: state }; }
  function unpackState(activity, saved) {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null;
    if (typeof saved.rev !== 'string' || saved.rev !== revOf(activity)) return null;
    if (!Object.prototype.hasOwnProperty.call(saved, 'state') || saved.state == null) return null;
    return saved.state;
  }

  var helpers = {
    runCheck: runCheck, runTryAgain: runTryAgain, runShowNext: runShowNext, runShowAll: runShowAll,
    summarize: summarize, feedbackFor: feedbackFor, orderActivities: orderActivities,
    neighbors: neighbors, splitParagraphs: splitParagraphs, hasInput: hasInput,
    whereLabel: whereLabel, exText: exText, packState: packState, unpackState: unpackState
  };

  /* ======================= DOM: the activity window ======================= */

  var ui = null;           // DOM refs, built on first open
  var cur = null;          // { entry, lesson, type, state, results, touched, cleanup, audioCleanup }
  var openNow = false;
  var returnFocus = null;
  var hideTimer = null;
  var renderSeq = 0;

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    for (var k in attrs || {}) {
      if (k === 'text') el.textContent = attrs[k];
      else if (k === 'html') el.innerHTML = attrs[k];   // static markup only, never content
      else el.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) el.appendChild(c); });
    return el;
  }

  var X_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
  var BOOK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 5.5c3-1 5.8-.8 8.5 1 2.7-1.8 5.5-2 8.5-1v13c-3-1-5.8-.8-8.5 1-2.7-1.8-5.5-2-8.5-1z"/><path d="M12 6.5v13"/></svg>';

  function reducedMotion() {
    return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function build() {
    if (ui) return;
    var r = {};
    r.prev = h('button', { type: 'button', 'class': 'eb-act-nav', html: '<span aria-hidden="true">←</span> Previous<span class="eb-act-wide"> activity</span>' });
    r.next = h('button', { type: 'button', 'class': 'eb-act-nav eb-act-nav-next', html: 'Next<span class="eb-act-wide"> activity</span> <span aria-hidden="true">→</span>' });
    r.where = h('span', { 'class': 'eb-act-where' });
    r.close = h('button', { type: 'button', 'class': 'eb-act-x', title: 'Close', 'aria-label': 'Close activity', html: X_SVG });
    r.num = h('span', { 'class': 'eb-act-num' });
    r.instr = h('span');
    r.title = h('h2', { 'class': 'eb-act-instr', id: 'eb-act-title', tabindex: '-1' }, [r.num, r.instr]);
    r.textLabel = h('span');
    r.textBtn = h('button', { type: 'button', 'class': 'eb-act-textbtn', title: 'Read the text', html: BOOK_SVG }, [r.textLabel]);
    r.audio = h('div', { 'class': 'eb-act-audio' });
    r.body = h('div', { 'class': 'eb-act-body' });
    r.showNext = h('button', { type: 'button', 'class': 'eb-act-btn', text: 'Show next answer' });
    r.showAll = h('button', { type: 'button', 'class': 'eb-act-btn', text: 'Show all answers' });
    r.startAgain = h('button', { type: 'button', 'class': 'eb-act-btn', text: 'Start again' });
    r.check = h('button', { type: 'button', 'class': 'eb-act-btn eb-act-primary', text: 'Check' });
    r.tryAgain = h('button', { type: 'button', 'class': 'eb-act-btn eb-act-primary', text: 'Try again' });
    r.panel = h('div', { 'class': 'eb-act-panel' }, [
      h('header', { 'class': 'eb-act-head' }, [r.prev, r.where, r.next, r.close]),
      h('div', { 'class': 'eb-act-scroll' }, [h('div', { 'class': 'eb-act-content' }, [r.title, r.textBtn, r.audio, r.body])]),
      h('footer', { 'class': 'eb-act-foot' }, [h('div', { 'class': 'eb-act-foot-in' },
        [r.showNext, r.showAll, r.startAgain, r.check, r.tryAgain])])
    ]);
    // Reading-text popup
    r.popTitle = h('h3', { 'class': 'eb-act-pop-title', id: 'eb-act-pop-title' });
    r.popClose = h('button', { type: 'button', 'class': 'eb-act-x', title: 'Close', 'aria-label': 'Close text', html: X_SVG });
    r.popBody = h('div', { 'class': 'eb-act-pop-body' });
    r.popCard = h('div', { 'class': 'eb-act-card eb-act-pop-card' }, [
      h('div', { 'class': 'eb-act-pop-head' }, [r.popTitle, r.popClose]), r.popBody]);
    r.pop = h('div', { 'class': 'eb-act-layer', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'eb-act-pop-title', hidden: '' }, [r.popCard]);
    // Feedback modal
    r.fbEmoji = h('div', { 'class': 'eb-act-fb-emoji', 'aria-hidden': 'true' });
    r.fbMsg = h('p', { 'class': 'eb-act-fb-msg', id: 'eb-act-fb-msg' });
    r.fbScore = h('p', { 'class': 'eb-act-fb-score' });
    r.fbOk = h('button', { type: 'button', 'class': 'eb-act-btn eb-act-primary', text: 'OK' });
    r.fbCard = h('div', { 'class': 'eb-act-card eb-act-fb-card' }, [r.fbEmoji, r.fbMsg, r.fbScore, r.fbOk]);
    r.fb = h('div', { 'class': 'eb-act-layer', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'eb-act-fb-msg', hidden: '' }, [r.fbCard]);

    r.root = h('div', { 'class': 'eb-act', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'eb-act-title', 'data-eb-nogesture': '', hidden: '' }, [r.panel, r.pop, r.fb]);
    document.body.appendChild(r.root);
    ui = r;

    r.close.addEventListener('click', close);
    r.prev.addEventListener('click', function () { go('prev'); });
    r.next.addEventListener('click', function () { go('next'); });
    r.textBtn.addEventListener('click', openText);
    r.popClose.addEventListener('click', closeText);
    r.fbOk.addEventListener('click', closeFeedback);
    r.pop.addEventListener('click', function (e) { if (e.target === r.pop) closeText(); });
    r.fb.addEventListener('click', function (e) { if (e.target === r.fb) closeFeedback(); });
    r.check.addEventListener('click', doCheck);
    r.tryAgain.addEventListener('click', doTryAgain);
    r.showNext.addEventListener('click', function () { applyAnswers(runShowNext); });
    r.showAll.addEventListener('click', function () { applyAnswers(runShowAll); });
    r.startAgain.addEventListener('click', doStartAgain);
    document.addEventListener('keydown', onKey, true);
  }

  /* ---- loading an activity into the window ---- */

  function storeKey(id) { return 'act:' + id; }
  function persist() {
    var st = EB.store;
    if (!st) return;
    var key = storeKey(cur.entry.id);
    if (!cur.touched) { if (st.remove) st.remove(key); return; }
    if (st.set(key, packState(cur.entry.activity, cur.state)) === false && st.saveFailed) st.saveFailed();
  }

  function initialState(type, activity) {
    try { return type.initialState ? type.initialState(activity) : {}; } catch (e) { return {}; }
  }

  function teardown() {
    if (!cur) return;
    runCleanup('cleanup');
    runCleanup('audioCleanup');
  }
  function runCleanup(k) {
    var fn = cur[k];
    cur[k] = null;
    if (typeof fn === 'function') { try { fn(); } catch (e) { /* ignore */ } }
  }

  function load(entry, order) {
    teardown();
    var a = entry.activity;
    var lesson = (root.BOOK && root.BOOK.lessons && root.BOOK.lessons[entry.lessonId]) || {};
    var type = EB.activityTypes[a.type] || null;
    var raw = EB.store ? EB.store.get(storeKey(a.id), null) : null;
    var saved = unpackState(a, raw);
    if (raw != null && saved == null && EB.store.remove) EB.store.remove(storeKey(a.id));   // stale: drop it
    cur = {
      entry: entry, lesson: lesson, type: type, results: null, touched: saved != null,
      state: saved != null ? saved : (type ? initialState(type, a) : {})
    };
    var nb = neighbors(order, a.id);
    cur.prevId = nb.prev;
    cur.nextId = nb.next;
    ui.prev.disabled = !nb.prev;
    ui.next.disabled = !nb.next;
    ui.where.textContent = whereLabel(lesson, a.page);
    ui.num.textContent = exText(a);
    ui.num.hidden = !ui.num.textContent;
    ui.instr.textContent = a.instruction || '';

    var text = a.textRef && lesson.texts ? lesson.texts[a.textRef] : null;
    ui.textBtn.hidden = !text;
    ui.textLabel.textContent = text ? (text.title || 'Read the text') : '';

    ui.audio.textContent = '';
    ui.audio.hidden = !a.audio;
    if (a.audio && EB.player && EB.player.mount) {
      try { cur.audioCleanup = EB.player.mount(ui.audio, a.audio); } catch (e) { /* player optional */ }
    }
    hideLayer(ui.pop);
    hideLayer(ui.fb);
    ui.panel.querySelector('.eb-act-scroll').scrollTop = 0;
    renderBody();
    note('open');
  }

  function renderBody() {
    runCleanup('cleanup');
    ui.body.textContent = '';
    if (!cur.type) {
      ui.body.appendChild(h('p', { 'class': 'eb-act-missing', text: 'This activity is not available yet.' }));
    } else {
      var seq = ++renderSeq;
      var onChange = function (next) {
        if (seq !== renderSeq || !cur) return;
        if (next !== undefined) cur.state = next;
        var wasChecked = !!cur.results;
        cur.touched = true;
        cur.results = null;
        persist();
        if (wasChecked) renderBody(); else syncButtons();
      };
      try {
        cur.cleanup = cur.type.render(ui.body, cur.entry.activity, cur.state, onChange, { results: cur.results });
      } catch (e) {
        ui.body.textContent = '';
        ui.body.appendChild(h('p', { 'class': 'eb-act-missing', text: 'This activity could not be shown.' }));
        if (root.console) root.console.error(e);
      }
    }
    syncButtons();
  }

  function syncButtons() {
    var t = cur.type, scorable = !!(t && t.scorable);
    ui.showNext.hidden = !scorable;
    ui.showAll.hidden = !t;
    ui.startAgain.hidden = !t;
    ui.check.hidden = !scorable || !cur.touched || !!cur.results;
    ui.tryAgain.hidden = !scorable || !cur.results;
  }

  /* ---- footer actions ---- */

  function doCheck() {
    cur.results = runCheck(cur.type, cur.entry.activity, cur.state);
    renderBody();
    var s = summarize(cur.results), fb = feedbackFor(s);
    ui.fbEmoji.textContent = fb.emoji;
    ui.fbMsg.textContent = fb.message;
    ui.fbScore.textContent = s.correct + ' / ' + s.total;
    ui.fbCard.className = 'eb-act-card eb-act-fb-card ' + (s.allCorrect ? 'is-good' : 'is-bad');
    showLayer(ui.fb, ui.fbOk);
    note('check', { correct: s.correct, total: s.total });
  }

  function doTryAgain() {
    cur.state = runTryAgain(cur.type, cur.entry.activity, cur.state, cur.results);
    cur.results = null;
    persist();
    renderBody();
    ui.check.focus();
  }

  function applyAnswers(fn) {
    cur.state = fn(cur.type, cur.entry.activity, cur.state);
    cur.results = null;
    cur.touched = true;
    persist();
    renderBody();
    note('answers');
  }

  var START_AGAIN_ASK = 'Start again? Your answers in this activity will be cleared.';

  function doStartAgain() {
    if (hasInput(cur.state) && typeof root.confirm === 'function' && !root.confirm(START_AGAIN_ASK)) return;
    cur.state = initialState(cur.type, cur.entry.activity);
    cur.results = null;
    cur.touched = false;
    persist();
    renderBody();
  }

  /* ---- popups inside the window ---- */

  function showLayer(layer, focusEl) {
    layer.hidden = false;
    if (focusEl) focusEl.focus();
  }
  function hideLayer(layer) { layer.hidden = true; }

  function openText() {
    var a = cur.entry.activity, text = cur.lesson.texts && cur.lesson.texts[a.textRef];
    if (!text) return;
    ui.popTitle.textContent = text.title || '';
    ui.popBody.textContent = '';
    splitParagraphs(text.body).forEach(function (p) { ui.popBody.appendChild(h('p', { text: p })); });
    ui.popBody.scrollTop = 0;
    showLayer(ui.pop, ui.popClose);
  }
  function closeText() { if (!ui.pop.hidden) { hideLayer(ui.pop); ui.textBtn.focus(); } }

  function closeFeedback() {
    if (ui.fb.hidden) return;
    hideLayer(ui.fb);
    if (!ui.tryAgain.hidden) ui.tryAgain.focus();
  }

  /* ---- keyboard: Esc closes the top layer, Tab stays inside ---- */

  function topLayer() {
    if (!ui.fb.hidden) return ui.fbCard;
    if (!ui.pop.hidden) return ui.popCard;
    return ui.panel;
  }

  function onKey(e) {
    if (!openNow) return;
    if (e.key === 'Escape' || e.key === 'Esc') {
      e.preventDefault();
      e.stopPropagation();
      if (!ui.fb.hidden) closeFeedback();
      else if (!ui.pop.hidden) closeText();
      else close();
    } else if (e.key === 'Tab') {
      trapFocus(e, topLayer());
    }
  }

  function trapFocus(e, scope) {
    var all = scope.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]');
    var list = Array.prototype.filter.call(all, function (el) {
      return !el.disabled && el.getClientRects().length > 0;
    });
    if (!list.length) { e.preventDefault(); return; }
    var first = list[0], last = list[list.length - 1], active = document.activeElement;
    var inside = scope.contains(active);
    if (e.shiftKey && (active === first || !inside)) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && (active === last || !inside)) { first.focus(); e.preventDefault(); }
  }

  /* ---- open / close / navigate ---- */

  function findEntry(id) {
    var order = orderActivities(root.BOOK && root.BOOK.lessons);
    for (var i = 0; i < order.length; i++) if (order[i].id === id) return { entry: order[i], order: order };
    return null;
  }

  function go(dir) {
    var id = dir === 'prev' ? cur.prevId : cur.nextId;
    if (!id) return;
    open(id);
    var btn = dir === 'prev' ? ui.prev : ui.next;
    if (!btn.disabled) btn.focus(); else ui.title.focus();
  }

  function open(id) {
    var found = findEntry(id);
    if (!found) {
      if (root.console) root.console.warn('EB.activities.open: unknown activity "' + id + '"');
      return false;
    }
    build();
    var wasOpen = openNow;
    if (!wasOpen) {
      // One thing at a time: the floating player would play on unseen under the window (C4),
      // and an open glossary popover would take the first Esc (D5).
      try { if (EB.player && EB.player.pause) EB.player.pause(); } catch (e) { /* optional */ }
      try { if (EB.glossary && EB.glossary.close) EB.glossary.close(); } catch (e) { /* optional */ }
      try { if (EB.hotspots && EB.hotspots.closeChooser) EB.hotspots.closeChooser(); } catch (e) { /* optional */ }
      try { if (EB.timer && EB.timer.minimize) EB.timer.minimize(); } catch (e) { /* optional: big timer -> chip */ }
      returnFocus = document.activeElement;
      clearTimeout(hideTimer);
      ui.root.hidden = false;
      void ui.root.offsetWidth;   // commit the hidden state so the entry transition runs
      ui.root.classList.add('is-open');
      document.body.classList.add('eb-modal-open');
      var app = document.getElementById('eb-app');
      if (app) app.setAttribute('aria-hidden', 'true');
      openNow = true;
    }
    load(found.entry, found.order);
    if (!wasOpen) ui.title.focus();
    return true;
  }

  function close() {
    if (!openNow) return;
    openNow = false;
    hideLayer(ui.pop);
    hideLayer(ui.fb);
    teardown();
    ui.root.classList.remove('is-open');
    document.body.classList.remove('eb-modal-open');
    var app = document.getElementById('eb-app');
    if (app) app.removeAttribute('aria-hidden');
    hideTimer = setTimeout(function () {
      ui.root.hidden = true;
      ui.body.textContent = '';
      ui.audio.textContent = '';
    }, reducedMotion() ? 0 : ANIM_MS);
    var back = returnFocus;
    returnFocus = null;
    if (back && back.focus && document.contains(back)) back.focus();
    cur = null;
  }

  function mark(el, ok) {
    unmark(el);
    el.classList.add(ok ? 'eb-act-ok' : 'eb-act-bad');
    el.appendChild(h('span', { 'class': 'eb-act-tick', 'aria-label': ok ? 'correct' : 'incorrect', text: ok ? '✓' : '✗' }));
  }
  function unmark(el) {
    el.classList.remove('eb-act-ok', 'eb-act-bad');
    var t = el.querySelectorAll(':scope > .eb-act-tick');
    for (var i = 0; i < t.length; i++) el.removeChild(t[i]);
  }

  EB.activities = {
    open: open,
    close: close,
    isOpen: function () { return openNow; },
    mark: mark,
    unmark: unmark,
    helpers: helpers
  };
  if (typeof module !== 'undefined') module.exports = helpers;
})(typeof window !== 'undefined' ? window : globalThis);
