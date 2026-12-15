/* Sign-in page: the two counters under the form ("Teachers online", "Teachers used").
   GET /api/stats -> {online, used}; the block stays hidden until real numbers arrive, and the
   online number is refreshed every minute while the page is visible. */
(function () {
  'use strict';
  var box = document.getElementById('stats');
  if (!box || !window.fetch) return;
  var online = document.getElementById('stat-online');
  var used = document.getElementById('stat-used');

  function whole(v) { if (typeof v !== 'number' && typeof v !== 'string' || v === '') return null; v = Number(v); return isFinite(v) && v >= 0 ? Math.floor(v) : null; }

  function show(d) {
    var a = whole(d && d.online), b = whole(d && d.used);
    if (a === null || b === null) return;
    online.textContent = String(a);
    used.textContent = String(b);
    box.classList.toggle('is-live', a > 0);
    box.hidden = false;
  }

  function load() {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    fetch('/api/stats', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(show)
      .catch(function () { /* offline or not deployed yet: the block stays as it is */ });
  }

  load();
  setInterval(load, 60 * 1000);
  document.addEventListener('visibilitychange', load);
})();
