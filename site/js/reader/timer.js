/* EB.timer — countdown (bottom-bar Timer button).
 * The big round widget is only for setting the time: minutes/seconds steppers (0–59),
 * start/pause, reset, close (closing stops it), options panel with the alarm sound (None, Beep,
 * Chime, Bell — synthesised with Web Audio, no files), remembered at "timerSound".
 * Once started it shrinks to a compact chip in the top-right corner (mm:ss, pause/resume, close)
 * that can be dragged anywhere and stays above everything, activity windows included (z 110), so
 * the page centre stays free. Tapping the chip's time (or the Timer button) brings the big widget
 * back. At 0 the chip flashes and the alarm plays.
 * The big widget can always be shrunk back to the chip (running or not, nothing is lost): its
 * "Shrink" button, Esc (it is the topmost layer, so it takes Esc before an activity window or a
 * popover), a press anywhere outside it, or opening an activity window (EB.timer.minimize()).
 * While it shows over an activity window, Tab stays inside it. Only ✕ stops and closes the timer.
 *   formatTimer(sec) -> "mm:ss"                    PURE
 *   clampField(v) -> 0..59                         PURE
 *   clampChip(x, y, w, h, vw, vh) -> {x, y}        PURE  keeps the chip on screen
 *   timerEscHandles(e, bigShowing) -> boolean      PURE  Esc shrinks the big widget
 *   shrinkOnPointer(bigShowing, inBox, onControl)  PURE  a press outside shrinks it
 *   minimize()                                     big widget -> chip (no-op when not showing)
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};

  function clampField(v) {
    v = Math.round(Number(v));
    return isFinite(v) ? Math.max(0, Math.min(59, v)) : 0;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function formatTimer(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    return pad(Math.floor(sec / 60)) + ':' + pad(sec % 60);
  }

  var SOUNDS = [['none', 'None'], ['beep', 'Beep'], ['chime', 'Chime'], ['bell', 'Bell']];
  var ctx = null;

  function audio() {
    if (!ctx) {
      var AC = root.AudioContext || root.webkitAudioContext;
      try { ctx = AC ? new AC() : null; } catch (e) { ctx = null; }
    }
    if (ctx && ctx.state === 'suspended') { try { ctx.resume(); } catch (e) { /* ignore */ } }
    return ctx;
  }
  function tone(c, freq, at, dur, type, vol) {
    var o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function playSound(kind) {
    var c = kind === 'none' ? null : audio();
    if (!c) return;
    var i;
    if (kind === 'beep') for (i = 0; i < 3; i++) tone(c, 880, i * 0.28, 0.16, 'square', 0.12);
    else if (kind === 'chime') [1046.5, 1318.5, 1568].forEach(function (f, k) { tone(c, f, k * 0.25, 1.1, 'sine', 0.22); });
    else if (kind === 'bell') [1, 2.76, 5.4].forEach(function (m, k) { tone(c, 440 * m, 0, 2.2 / (k + 1), 'sine', 0.25 / (k + 1)); });
  }

  function timerEscHandles(e, bigShowing) {
    return (e.key === 'Escape' || e.key === 'Esc') && !!bigShowing && !e.defaultPrevented;
  }
  function shrinkOnPointer(bigShowing, inBox, onControl) {
    return !!bigShowing && !inBox && !onControl;
  }

  function clampChip(x, y, w, h, vw, vh) {
    return { x: Math.max(0, Math.min(Math.max(0, vw - w), x)), y: Math.max(0, Math.min(Math.max(0, vh - h), y)) };
  }

  var impl = { minimize: function () {} };   // replaced by the browser part
  var api = EB.timer = { formatTimer: formatTimer, clampField: clampField, timerEscHandles: timerEscHandles,
    clampChip: clampChip, shrinkOnPointer: shrinkOnPointer, minimize: function () { impl.minimize(); } };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof document === 'undefined') return;

  var el = {}, open = false, running = false, done = false, chip = false;
  var initial = 300, remaining = 300, endAt = 0, tick = 0, sound = 'beep';
  var RING = 2 * Math.PI * 54;

  function make(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function ico(d) { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'; }
  function btn(cls, label, html) {
    var b = make('button', cls);
    b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
    b.innerHTML = html;
    return b;
  }

  function render() {
    el.min.textContent = pad(Math.floor(remaining / 60));
    el.sec.textContent = pad(remaining % 60);
    el.ring.style.strokeDashoffset = String(RING * (1 - (initial ? remaining / initial : 0)));
    el.go.innerHTML = running ? ico('M8 5v14M16 5v14') : ico('M7 4.5v15l12-7.5z');
    var l = running ? 'Pause' : 'Start';
    el.go.title = l; el.go.setAttribute('aria-label', l);
    el.box.classList.toggle('is-done', done);
    el.box.classList.toggle('is-running', running);
    el.readout.setAttribute('aria-label', formatTimer(remaining));
    el.chipTime.textContent = formatTimer(remaining);
    el.chipGo.innerHTML = running ? ico('M8 5v14M16 5v14') : ico('M7 4.5v15l12-7.5z');
    var cl = running ? 'Pause timer' : 'Resume timer';
    el.chipGo.title = cl; el.chipGo.setAttribute('aria-label', cl);
    el.chip.classList.toggle('is-done', done);
    el.chip.classList.toggle('is-running', running);
  }

  // Which face is showing: the big setting widget or the compact running chip.
  function showChip(on) {
    chip = on;
    el.box.hidden = !open || on;
    el.chip.hidden = !open || !on;
    if (on) el.opts.hidden = true;
  }

  function bigShowing() { return open && !chip; }
  // Big widget -> chip; focus follows when it was inside the widget.
  function minimize() {
    if (!bigShowing()) return;
    var hadFocus = el.box.contains(document.activeElement);
    showChip(true);
    if (hadFocus) el.chipTime.focus();
  }
  function showBig() {
    showChip(false);
    el.go.focus();
  }

  function stop() { running = false; if (tick) { root.clearInterval(tick); tick = 0; } }

  function finish() {
    stop();
    remaining = 0; done = true;
    playSound(sound);
    render();
  }
  function onTick() {
    remaining = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
    if (remaining <= 0) finish(); else render();
  }
  function start() {
    audio();   // create/resume the audio context inside the user's click so the alarm may play later
    if (done || remaining <= 0) { done = false; remaining = initial; }
    if (remaining <= 0) return;
    running = true;
    endAt = Date.now() + remaining * 1000;
    tick = root.setInterval(onTick, 200);
    render();
    var fromBox = el.box.contains(document.activeElement);
    showChip(true);
    if (fromBox) el.chipGo.focus();
  }
  function pause() { stop(); render(); }
  function reset() { stop(); done = false; remaining = initial; render(); }

  function step(unit, delta) {
    if (running) return;
    var m = Math.floor(initial / 60), s = initial % 60;
    if (unit === 'm') m = clampField(m + delta); else s = clampField(s + delta);
    initial = remaining = m * 60 + s;
    done = false;
    render();
  }

  function setOpen(o) {
    open = o;
    el.open.setAttribute('aria-pressed', o ? 'true' : 'false');
    if (!o) { stop(); done = false; remaining = initial; el.opts.hidden = true; render(); }
    showChip(false);
  }

  function onBarButton() {
    if (!open) { setOpen(true); el.go.focus(); }
    else if (chip) showBig();                       // bring back the setting widget
    else if (running) showChip(true);               // big widget while running -> chip again
    else setOpen(false);
  }

  function buildChip() {
    var c = make('div', 'eb-tm-chip');
    c.hidden = true;
    c.setAttribute('role', 'group');
    c.setAttribute('aria-label', 'Timer');
    c.setAttribute('data-eb-nogesture', '');
    var t = make('button', 'eb-tm-chip-time', '00:00');
    t.type = 'button';
    t.title = 'Show timer';
    t.setAttribute('role', 'timer');
    t.addEventListener('click', showBig);
    var go = btn('eb-tm-chip-btn', 'Pause timer', '');
    go.addEventListener('click', function () { if (running) pause(); else start(); });
    var x = btn('eb-tm-chip-btn', 'Close timer', ico('m6 6 12 12M18 6 6 18'));
    x.addEventListener('click', function () { setOpen(false); });
    c.appendChild(t); c.appendChild(go); c.appendChild(x);
    // Drag anywhere on the chip; a short tap still clicks its buttons.
    var drag = null;
    c.addEventListener('pointerdown', function (e) {
      if (e.button != null && e.button !== 0) return;
      e.stopPropagation();
      var r = c.getBoundingClientRect();
      drag = { sx: e.clientX, sy: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false, id: e.pointerId };
    });
    c.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 6) return;
      if (!drag.moved) { drag.moved = true; try { c.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
      var p = clampChip(e.clientX - drag.dx, e.clientY - drag.dy, c.offsetWidth, c.offsetHeight,
        document.documentElement.clientWidth || root.innerWidth, document.documentElement.clientHeight || root.innerHeight);
      c.style.left = p.x + 'px'; c.style.top = p.y + 'px'; c.style.right = 'auto';
      c.classList.add('is-dragging');
    });
    function end(e) {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.moved) {   // a drag must not also press the button under the finger
        var stopClick = function (ev) { ev.stopPropagation(); ev.preventDefault(); };
        c.addEventListener('click', stopClick, true);
        setTimeout(function () { c.removeEventListener('click', stopClick, true); }, 0);
      }
      drag = null;
      c.classList.remove('is-dragging');
    }
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    el.chip = c; el.chipTime = t; el.chipGo = go;
    document.body.appendChild(c);
  }

  function trapTab(e) {
    var list = Array.prototype.filter.call(el.box.querySelectorAll('button, input'), function (b) {
      return !b.disabled && b.getClientRects().length > 0;
    });
    e.stopImmediatePropagation();   // the activity window's own Tab trap listens on document too
    if (!list.length) { e.preventDefault(); return; }
    var first = list[0], last = list[list.length - 1], a = document.activeElement;
    if (e.shiftKey && a === first) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && a === last) { first.focus(); e.preventDefault(); }
  }

  function stepper(unit) {
    var col = make('div', 'eb-tm-col');
    var word = unit === 'm' ? 'minutes' : 'seconds';
    var up = btn('eb-tm-step', 'More ' + word, ico('M6 14.5l6-6 6 6'));
    var dn = btn('eb-tm-step', 'Fewer ' + word, ico('M6 9.5l6 6 6-6'));
    var num = make('span', 'eb-tm-num', '00');
    up.addEventListener('click', function () { step(unit, 1); });
    dn.addEventListener('click', function () { step(unit, -1); });
    col.appendChild(up); col.appendChild(num); col.appendChild(dn);
    return { col: col, num: num };
  }

  function build() {
    var box = make('div', 'eb-tm');
    box.hidden = true;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Timer');
    box.innerHTML = '<svg class="eb-tm-ring" viewBox="0 0 120 120" aria-hidden="true">' +
      '<circle class="eb-tm-track" cx="60" cy="60" r="54"/><circle class="eb-tm-prog" cx="60" cy="60" r="54" ' +
      'stroke-dasharray="' + RING + '"/></svg>';
    el.ring = box.querySelector('.eb-tm-prog');
    el.box = box;
    var readout = make('div', 'eb-tm-read');
    readout.setAttribute('role', 'timer');
    var m = stepper('m'), s = stepper('s');
    el.min = m.num; el.sec = s.num; el.readout = readout;
    readout.appendChild(m.col); readout.appendChild(make('span', 'eb-tm-colon', ':')); readout.appendChild(s.col);
    var row = make('div', 'eb-tm-row');
    el.go = btn('eb-tm-btn eb-tm-go', 'Start', '');
    el.go.addEventListener('click', function () { if (running) pause(); else start(); });
    var rs = btn('eb-tm-btn', 'Reset', ico('M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4.5 4.5v4h4'));
    rs.addEventListener('click', reset);
    var op = btn('eb-tm-btn', 'Timer options', ico('M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5'));
    row.appendChild(el.go); row.appendChild(rs); row.appendChild(op);
    var cl = btn('eb-tm-close', 'Close timer', ico('m6 6 12 12M18 6 6 18'));
    cl.addEventListener('click', function () { setOpen(false); el.open.focus(); });
    var mn = btn('eb-tm-min', 'Shrink timer to the corner', ico('M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7'));
    mn.addEventListener('click', minimize);
    var opts = make('div', 'eb-tm-opts');
    opts.hidden = true;
    opts.appendChild(make('div', 'eb-tm-opts-h', 'Alarm sound'));
    SOUNDS.forEach(function (sd) {
      var lab = make('label', 'eb-tm-opt');
      var r = document.createElement('input');
      r.type = 'radio'; r.name = 'eb-tm-sound'; r.value = sd[0]; r.checked = sd[0] === sound;
      r.addEventListener('change', function () {
        sound = sd[0];
        if (EB.store) EB.store.set('timerSound', sound);
        playSound(sound);   // preview
      });
      lab.appendChild(r); lab.appendChild(make('span', null, sd[1]));
      opts.appendChild(lab);
    });
    op.addEventListener('click', function () {
      opts.hidden = !opts.hidden;
      op.setAttribute('aria-expanded', String(!opts.hidden));
    });
    el.opts = opts;
    box.appendChild(mn); box.appendChild(cl); box.appendChild(readout); box.appendChild(row); box.appendChild(opts);
    document.body.appendChild(box);
  }

  function init() {
    el.open = document.getElementById('eb-timer');
    if (!el.open) return;
    var saved = EB.store ? EB.store.get('timerSound', 'beep') : 'beep';
    if (SOUNDS.some(function (x) { return x[0] === saved; })) sound = saved;
    build();
    buildChip();
    el.open.setAttribute('aria-pressed', 'false');
    el.open.addEventListener('click', onBarButton);
    impl.minimize = minimize;
    // Capture phase, registered before the activity window's handler: the big widget is the
    // topmost layer, so the first Esc shrinks it (the next one closes what is underneath).
    document.addEventListener('keydown', function (e) {
      if (timerEscHandles(e, bigShowing())) {
        e.preventDefault();
        e.stopImmediatePropagation();   // the activity window listens on document too
        minimize();
        if (!el.chip.contains(document.activeElement)) el.chipTime.focus();
      } else if (e.key === 'Tab' && bigShowing() && el.box.contains(document.activeElement) &&
                 document.body.classList.contains('eb-modal-open')) {
        trapTab(e);   // over an activity window: Tab stays in the widget
      }
    }, true);
    document.addEventListener('pointerdown', function (e) {
      var t = e.target;
      if (shrinkOnPointer(bigShowing(), el.box.contains(t), el.open.contains(t) || el.chip.contains(t))) minimize();
    }, true);
    render();
  }
  init();
})(typeof window !== 'undefined' ? window : globalThis);
