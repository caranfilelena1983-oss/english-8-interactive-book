/* Which activities of the book are used (for the administrator's panel). Loaded by the book on
   the teacher site only (library/build.py adds the tag to the copied index.html).

   The book calls EB.track(kind, id, data) when an activity is opened ("open"), checked ("check",
   {correct, total}), has its answers shown ("answers", "key") or a recording is played
   ("audio"). The numbers are added up in this browser and sent as one small report
   (POST /api/track; the session cookie says who): about half a minute after the first action,
   then at most every ten minutes, and when the tab is left. A report that could not be delivered
   stays here and goes out again later with the same id, so it is never counted twice. */
(function () {
  'use strict';
  var m = /^\/books\/([a-z0-9][a-z0-9-]*)\//.exec(location.pathname);
  if (!m) return;
  var BOOK = m[1];
  var KEY = 'teacher-library:track:' + BOOK;
  var FIRST = 30 * 1000;          // the first report after the first action
  var EVERY = 10 * 60 * 1000;     // later reports, while the book is in use
  var GAP = 5 * 60 * 1000;        // leaving the tab sends what is waiting, unless a report went out this recently
  var RETRY = 2 * 60 * 1000;      // after a report that could not be delivered (once; then every EVERY)
  var MAX_IDS = 400;              // as many activities as the server takes in one report

  var timer = null;
  var busy = false;
  var fails = 0;
  var stopped = false;            // signed out: nothing more is sent from this page

  function load() {
    try {
      var v = JSON.parse(window.localStorage.getItem(KEY) || 'null');
      if (v && typeof v === 'object' && v.wait && typeof v.wait === 'object') return v;
    } catch (e) { /* storage blocked or damaged: start empty */ }
    return { wait: {}, sent: null, at: 0 };
  }
  function save(v) {
    try { window.localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* the numbers of this visit are lost, nothing else */ }
  }
  function has(obj) { for (var k in obj) if (Object.prototype.hasOwnProperty.call(obj, k)) return true; return false; }
  function rid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }

  function track(kind, id, data) {
    if (stopped || typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,47}$/.test(id)) return;
    var st = load();                       // read again each time: the book may be open in two tabs
    var e = st.wait[id];
    if (!e) {
      if (Object.keys(st.wait).length >= MAX_IDS) return;
      e = st.wait[id] = {};
    }
    if (kind === 'open') e.o = (e.o || 0) + 1;
    else if (kind === 'answers' || kind === 'key') e.k = (e.k || 0) + 1;
    else if (kind === 'audio') e.a = (e.a || 0) + 1;
    else if (kind === 'check') {
      e.c = (e.c || 0) + 1;
      var total = data && Number(data.total) > 0 ? Math.floor(Number(data.total)) : 0;
      var correct = total ? Math.max(0, Math.min(total, Math.floor(Number(data.correct) || 0))) : 0;
      if (total && (!e.t || correct / total >= (e.b || 0) / e.t)) { e.b = correct; e.t = total; }   // the best result
    } else return;
    save(st);
    plan();
  }

  function plan(delay) {
    if (timer || stopped) return;
    var st = load();
    if (!st.sent && !has(st.wait)) return;
    if (delay === undefined) {
      var since = Date.now() - (Number(st.at) || 0);
      delay = st.at ? Math.max(FIRST, EVERY - since) : FIRST;
    }
    timer = setTimeout(function () { timer = null; send(); }, delay);
  }

  function send() {
    if (busy || stopped) return;
    var st = load();
    if (!st.sent) {
      if (!has(st.wait)) return;
      st.sent = { id: rid(), ex: st.wait };
      st.wait = {};
      save(st);
    }
    var report = st.sent;
    busy = true;
    var done = function (status) {
      busy = false;
      var now = load();
      var mine = now.sent && now.sent.id === report.id;
      if (status === 204 || status === 400 || status === 413) {      // counted, or never acceptable: let it go
        if (mine) now.sent = null;
        fails = 0;
        now.at = Date.now();
        save(now);
        plan();
      } else if (status === 401) {                                    // access closed: stop, back to the sign-in page
        stopped = true;
        try { window.localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
        location.href = '/';
      } else if (status === 403) {                                    // signed out: keep it for the next sign-in
        stopped = true;
      } else {
        plan(++fails > 1 ? EVERY : RETRY);                            // no network, or the site could not save it now
      }
    };
    try {
      fetch('/api/track', {
        method: 'POST', credentials: 'same-origin', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ book: BOOK, id: report.id, ex: report.ex })
      }).then(function (r) { done(r.status); }, function () { done(0); });
    } catch (e) { done(0); }
  }

  function leaving() {
    var st = load();
    if (!st.sent && !has(st.wait)) return;
    if (Date.now() - (Number(st.at) || 0) < GAP) return;
    if (timer) { clearTimeout(timer); timer = null; }
    send();
  }

  window.EB = window.EB || {};
  window.EB.track = track;
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') leaving(); });
  window.addEventListener('pagehide', leaving);
  plan();     // something left from the last visit
})();
