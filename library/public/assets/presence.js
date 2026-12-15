/* A sign of life for the "Teachers online" counter: while a library or book page is open and
   visible, tell the site every few minutes that this teacher is here (POST /api/ping; the
   session cookie says who). Loaded by library.html and, on the teacher site only, by the book
   (library/build.py adds the tag to the copied index.html). Failures are ignored; the answer
   401 means the administrator has closed this teacher's access: back to the sign-in page. */
(function () {
  'use strict';
  var EVERY = 3 * 60 * 1000;      // while the tab stays visible
  var AT_LEAST = 60 * 1000;       // never more often than this (coming back to the tab)
  var last = 0;

  function ping() {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    var now = Date.now();
    if (now - last < AT_LEAST) return;
    last = now;
    try {
      fetch('/api/ping', { method: 'POST', credentials: 'same-origin', keepalive: true })
        .then(function (r) { if (r.status === 401) location.href = '/?err=blocked'; })
        .catch(function () {});
    } catch (e) { /* no network, old browser: the counter just does not see this visit */ }
  }

  ping();
  setInterval(ping, EVERY);
  document.addEventListener('visibilitychange', ping);
})();
