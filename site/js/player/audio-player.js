/* EB.player — audio for the book (mp3 made ahead of time by tools/build_audio.py).
 *
 *   EB.player.play(id)        word entry -> plain Audio, no panel; otherwise open/replace the
 *                             floating draggable panel and start playback (one panel at a time)
 *   EB.player.playWord(id)    always the panel-less sound
 *   EB.player.mount(el, id)   inline player inside `el` (used inside activities); returns cleanup()
 *   EB.player.close()         close the floating panel
 *   EB.player.pause()         pause the floating panel and any word sound (the panel stays; the
 *                             activity window calls this when it opens, since it covers the panel)
 *
 * Data: BOOK.audio[id] = {src, title, transcript, word?}. Unknown id / load error -> an
 * "Audio unavailable" message in the player (never silent, never throws). Volume and speed are
 * remembered in EB.store key "player". Stacking: floating panel z 50 (above the book, answers
 * panel and drawer, below activity overlays >= 100 — inside activities use mount()).
 *
 * Pure helpers (Node-testable): formatTime, transcriptOf, isWord, clampVolume, normSpeed.
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  var SPEEDS = [0.75, 1, 1.25];
  var UNAVAILABLE = 'Audio unavailable';

  /* ---------- pure helpers ---------- */

  function formatTime(sec) {
    var s = Number(sec);
    if (!isFinite(s) || s < 0) s = 0;
    s = Math.floor(s);
    var r = s % 60;
    return Math.floor(s / 60) + ':' + (r < 10 ? '0' : '') + r;
  }

  function transcriptOf(entry) {
    if (!entry) return '';
    if (typeof entry.transcript === 'string') return entry.transcript;
    if (!entry.segments) return '';
    return entry.segments.map(function (seg) {
      var t = seg.text || '';
      return seg.speaker ? seg.speaker + ': ' + t : t;
    }).join('\n\n');
  }

  function isWord(entry) { return !!(entry && entry.word); }

  function clampVolume(v) {
    v = Number(v);
    if (!isFinite(v)) return 1;
    return Math.min(1, Math.max(0, v));
  }

  function normSpeed(v) {
    return SPEEDS.indexOf(Number(v)) >= 0 ? Number(v) : 1;
  }

  // play() rejections that are not load failures: autoplay blocked, or interrupted by pause/src swap.
  function isBenignPlayError(e) {
    return !!e && (e.name === 'NotAllowedError' || e.name === 'AbortError');
  }

  // The cue with start <= t < end, else null (between cues -> show nothing).
  function cueAt(cues, t) {
    if (!cues || !cues.length || typeof t !== 'number' || !isFinite(t)) return null;
    for (var i = 0; i < cues.length; i++) {
      if (cues[i].start <= t && t < cues[i].end) return cues[i];
    }
    return null;
  }

  function captionText(cue) {
    if (!cue) return '';
    return cue.speaker ? cue.speaker + ': ' + (cue.text || '') : (cue.text || '');
  }

  var api = {
    cueAt: cueAt, captionText: captionText,
    isBenignPlayError: isBenignPlayError, formatTime: formatTime, transcriptOf: transcriptOf, isWord: isWord,
    clampVolume: clampVolume, normSpeed: normSpeed, SPEEDS: SPEEDS
  };
  EB.player = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;   // Node: helpers only

  /* ---------- DOM helpers ---------- */

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function svg(path, cls) {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    if (cls) s.setAttribute('class', cls);
    var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', path);
    s.appendChild(p);
    return s;
  }

  var ICON_PLAY = 'M8 5.5v13l10.5-6.5z';
  var ICON_PAUSE = 'M8.5 5.5v13M15.5 5.5v13';
  var ICON_CLOSE = 'm6 6 12 12M18 6 6 18';
  var ICON_VOL = 'M4 9.5h3.2L11.5 6v12l-4.3-3.5H4zM15 9.2a4 4 0 0 1 0 5.6';

  function entryOf(id) {
    var B = root.BOOK;
    return B && B.audio && Object.prototype.hasOwnProperty.call(B.audio, id) ? B.audio[id] : null;
  }

  function prefs() {
    var p = (EB.store && EB.store.get('player', null)) || {};
    return { volume: clampVolume(p.volume == null ? 1 : p.volume), speed: normSpeed(p.speed),
             captions: p.captions !== false };
  }
  function savePrefs(p) {
    if (EB.store) EB.store.set('player', { volume: p.volume, speed: p.speed, captions: p.captions !== false });
  }

  /* ---------- one player (controls + <audio>) ---------- */

  // opts.floating -> adds a close button (drag handle = .eb-pl-head).
  function createPlayer(id, opts) {
    opts = opts || {};
    var entry = entryOf(id);
    var pf = prefs();
    var audio = null, dead = false, seeking = false;

    var wrap = el('div', 'eb-player ' + (opts.floating ? 'is-floating' : 'is-inline'));
    wrap.setAttribute('data-eb-nogesture', '');
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Audio player');

    var head = el('div', 'eb-pl-head');
    head.appendChild(el('div', 'eb-pl-title', (entry && entry.title) || 'Audio'));
    var closeBtn = null;
    if (opts.floating) {
      closeBtn = el('button', 'eb-pl-btn eb-pl-close');
      closeBtn.type = 'button';
      closeBtn.title = 'Close';
      closeBtn.setAttribute('aria-label', 'Close player');
      closeBtn.appendChild(svg(ICON_CLOSE));
      head.appendChild(closeBtn);
    }
    wrap.appendChild(head);

    var msg = el('div', 'eb-pl-msg', UNAVAILABLE);
    msg.setAttribute('role', 'alert');
    msg.hidden = true;
    wrap.appendChild(msg);

    var row = el('div', 'eb-pl-row');
    var playBtn = el('button', 'eb-pl-btn eb-pl-play');
    playBtn.type = 'button';
    playBtn.title = 'Play';
    playBtn.setAttribute('aria-label', 'Play');
    playBtn.appendChild(svg(ICON_PLAY));
    var cur = el('span', 'eb-pl-time', '0:00');
    var seek = el('input', 'eb-pl-seek');
    seek.type = 'range'; seek.min = '0'; seek.max = '1000'; seek.step = '1'; seek.value = '0';
    seek.setAttribute('aria-label', 'Seek');
    var dur = el('span', 'eb-pl-time', '0:00');
    row.appendChild(playBtn); row.appendChild(cur); row.appendChild(seek); row.appendChild(dur);
    wrap.appendChild(row);

    var row2 = el('div', 'eb-pl-row eb-pl-row2');
    var vol = el('label', 'eb-pl-vol');
    vol.appendChild(svg(ICON_VOL, 'eb-pl-volico'));
    var vslider = el('input', 'eb-pl-volrange');
    vslider.type = 'range'; vslider.min = '0'; vslider.max = '1'; vslider.step = '0.05';
    vslider.value = String(pf.volume);
    vslider.setAttribute('aria-label', 'Volume');
    vol.appendChild(vslider);
    row2.appendChild(vol);

    var speeds = el('div', 'eb-pl-speeds');
    speeds.setAttribute('role', 'group');
    speeds.setAttribute('aria-label', 'Speed');
    var sBtns = SPEEDS.map(function (sp) {
      var b = el('button', 'eb-pl-speed', String(sp) + '×');
      b.type = 'button';
      b.setAttribute('data-speed', String(sp));
      b.addEventListener('click', function () { setSpeed(sp, true); });
      speeds.appendChild(b);
      return b;
    });
    row2.appendChild(speeds);

    var trBtn = el('button', 'eb-pl-tr', 'Transcript');
    trBtn.type = 'button';
    trBtn.setAttribute('aria-expanded', 'false');
    var ccBtn = el('button', 'eb-pl-cc', 'CC');
    ccBtn.type = 'button';
    ccBtn.title = 'Subtitles';
    ccBtn.setAttribute('aria-label', 'Subtitles');
    row2.appendChild(ccBtn);
    row2.appendChild(trBtn);
    wrap.appendChild(row2);

    var cues = entry && entry.cues && entry.cues.length ? entry.cues : null;
    var cap = el('div', 'eb-pl-caption');
    wrap.appendChild(cap);
    var capCue = null;

    function renderCaption() {
      var cue = pf.captions && audio ? cueAt(cues, audio.currentTime) : null;
      if (cue === capCue) return;
      capCue = cue;
      if (cue) cap.textContent = captionText(cue);   // old text stays while it fades out
      cap.classList.toggle('is-on', !!cue);
    }
    function setCaptions(on, save) {
      pf.captions = on;
      ccBtn.setAttribute('aria-pressed', String(on));
      ccBtn.classList.toggle('is-on', on);
      capCue = undefined;
      if (!on) cap.classList.remove('is-on');
      renderCaption();
      if (save) savePrefs(pf);
    }
    if (!cues) { ccBtn.hidden = true; cap.hidden = true; }
    setCaptions(pf.captions, false);
    ccBtn.addEventListener('click', function () { setCaptions(!pf.captions, true); });

    var trBox = el('div', 'eb-pl-transcript');
    trBox.hidden = true;
    trBox.tabIndex = 0;
    trBox.textContent = transcriptOf(entry);
    wrap.appendChild(trBox);

    trBtn.addEventListener('click', function () {
      trBox.hidden = !trBox.hidden;
      trBtn.setAttribute('aria-expanded', String(!trBox.hidden));
      trBtn.classList.toggle('is-on', !trBox.hidden);
    });

    function fail() {
      msg.hidden = false;
      wrap.classList.add('is-error');
      playBtn.disabled = true;
      seek.disabled = true;
    }

    function setPlaying(on) {
      playBtn.title = on ? 'Pause' : 'Play';
      playBtn.setAttribute('aria-label', on ? 'Pause' : 'Play');
      playBtn.replaceChild(svg(on ? ICON_PAUSE : ICON_PLAY), playBtn.firstChild);
      playBtn.classList.toggle('is-playing', on);
    }

    function setSpeed(sp, save) {
      pf.speed = sp;
      sBtns.forEach(function (b) {
        var on = Number(b.getAttribute('data-speed')) === sp;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      if (audio) {
        try { audio.playbackRate = sp; } catch (e) { /* ignore */ }
      }
      if (save) savePrefs(pf);
    }

    function refreshTime() {
      if (!audio) return;
      var d = audio.duration;
      cur.textContent = formatTime(audio.currentTime);
      dur.textContent = formatTime(d);
      renderCaption();
      if (!seeking) seek.value = isFinite(d) && d > 0 ? String(Math.round(audio.currentTime / d * 1000)) : '0';
    }

    function startPlay() {
      if (!audio || dead) return;
      try {
        if (audio.ended) audio.currentTime = 0;
        var pr = audio.play();
        if (pr && pr.catch) pr.catch(function (e) {
          if (isBenignPlayError(e)) return;   // autoplay blocked: user presses Play
          if (!dead) fail();
        });
      } catch (e) { fail(); }
    }

    if (!entry || !entry.src) {
      fail();
      setSpeed(pf.speed, false);
      trBtn.hidden = true;
    } else {
      audio = new Audio();
      audio.preload = 'auto';
      audio.volume = pf.volume;
      audio.addEventListener('loadedmetadata', function () { setSpeed(pf.speed, false); refreshTime(); });
      audio.addEventListener('timeupdate', refreshTime);
      audio.addEventListener('durationchange', refreshTime);
      var counted = false;
      audio.addEventListener('play', function () {
        setPlaying(true);
        if (counted) return;             // once per opened player, not per pause/resume
        counted = true;
        // a hosting site may count which recordings are played (see EB.track in activities/shell.js)
        try { if (typeof EB.track === 'function') EB.track('audio', id, null); } catch (e) { /* ignore */ }
      });
      audio.addEventListener('pause', function () { setPlaying(false); });
      audio.addEventListener('ended', function () { setPlaying(false); renderCaption(); });
      audio.addEventListener('seeked', renderCaption);
      audio.addEventListener('error', function () { if (!dead) fail(); });
      audio.src = entry.src;
      setSpeed(pf.speed, false);

      playBtn.addEventListener('click', function () {
        if (audio.paused) startPlay(); else audio.pause();
      });
      seek.addEventListener('input', function () {
        seeking = true;
        var d = audio.duration;
        if (isFinite(d) && d > 0) { audio.currentTime = seek.value / 1000 * d; cur.textContent = formatTime(audio.currentTime); }
      });
      seek.addEventListener('change', function () { seeking = false; });
      vslider.addEventListener('input', function () {
        pf.volume = clampVolume(vslider.value);
        audio.volume = pf.volume;
        savePrefs(pf);
      });
    }

    function destroy() {
      dead = true;
      if (audio) {
        try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch (e) { /* ignore */ }
      }
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    }

    function pause() {
      if (audio && !dead) { try { audio.pause(); } catch (e) { /* ignore */ } }
    }

    return { el: wrap, head: head, closeBtn: closeBtn, start: startPlay, pause: pause, destroy: destroy };
  }

  /* ---------- floating panel ---------- */

  var floating = null;   // {pl, id}

  function close() {
    if (floating) { floating.pl.destroy(); floating = null; }
  }

  function makeDraggable(box, handle) {
    var drag = null;
    handle.addEventListener('pointerdown', function (e) {
      if (e.target.closest && e.target.closest('button')) return;
      if (e.button != null && e.button !== 0) return;
      e.stopPropagation();
      var r = box.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      try { handle.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      box.classList.add('is-dragging');
    });
    handle.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var w = box.offsetWidth, h = box.offsetHeight;
      var x = Math.min(Math.max(0, e.clientX - drag.dx), Math.max(0, root.innerWidth - w));
      var y = Math.min(Math.max(0, e.clientY - drag.dy), Math.max(0, root.innerHeight - h));
      box.style.left = x + 'px';
      box.style.top = y + 'px';
      box.style.right = 'auto';
      box.style.bottom = 'auto';
      box.style.transform = 'none';
    });
    function end() { drag = null; box.classList.remove('is-dragging'); }
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  function openFloating(id) {
    close();
    var pl = createPlayer(id, { floating: true });
    floating = { pl: pl, id: id };
    pl.closeBtn.addEventListener('click', close);
    pl.el.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
    });
    makeDraggable(pl.el, pl.head);
    document.body.appendChild(pl.el);
    pl.start();
    return pl;
  }

  /* ---------- words ---------- */

  var wordAudio = null;

  function playWord(id) {
    var entry = entryOf(id);
    try {
      if (wordAudio) { wordAudio.pause(); wordAudio = null; }
      if (!entry || !entry.src) { openFloating(id); return; }
      var a = new Audio(entry.src);
      wordAudio = a;
      a.volume = prefs().volume;
      a.addEventListener('error', function () { if (wordAudio === a) { wordAudio = null; openFloating(id); } });
      var pr = a.play();
      if (pr && pr.catch) pr.catch(function (e) {
        if (isBenignPlayError(e)) return;
        if (wordAudio === a) { wordAudio = null; openFloating(id); }
      });
    } catch (e) { /* never throw */ }
  }

  function play(id) {
    try {
      var entry = entryOf(id);
      if (isWord(entry)) { playWord(id); return; }
      if (wordAudio) { wordAudio.pause(); wordAudio = null; }
      openFloating(id);
    } catch (e) { /* never throw */ }
  }

  /* ---------- inline (inside activities) ---------- */

  function mount(container, id) {
    try {
      close();   // one player at a time
      var pl = createPlayer(id, { floating: false });
      container.appendChild(pl.el);
      return function cleanup() { try { pl.destroy(); } catch (e) { /* ignore */ } };
    } catch (e) {
      return function () {};
    }
  }

  function pauseAll() {
    try {
      if (floating) floating.pl.pause();
      if (wordAudio) { wordAudio.pause(); wordAudio = null; }
    } catch (e) { /* never throw */ }
  }

  api.play = play;
  api.pause = pauseAll;
  api.playWord = playWord;
  api.mount = mount;
  api.close = close;
})(typeof window !== 'undefined' ? window : globalThis);
