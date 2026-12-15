/* EB.unitVideo — a "unit opener" page with the unit's intro video, before the first printed page
 * of every unit.
 *
 * Data: BOOK.unitVideos = [{unit, title, page (first page of the unit), color, accent, src,
 * poster, duration (s), values: [..], question}] (content/unit_videos.json, written by
 * tools/video/web_videos.py together with site/video/unitN.mp4 + unitN.jpg).
 *
 * Each video gets one virtual page "unit-N" (js/reader/pages.js) right before `page`: the cover
 * picture of the video with a big play button, the unit's values and question, and the list of
 * its lessons (each jumps to its page). Printed page numbers never shift. Play opens the video
 * in a window over the book (z 120, above activities; <body>.eb-modal-open while open, Esc or
 * the backdrop closes it, focus returns to the play button). The video file is loaded only then.
 * A missing or broken file shows "Video unavailable" (never silent, never throws).
 *
 *   EB.unitVideo.open(unit) -> boolean    open the player for a unit number
 *   EB.unitVideo.close()
 *   EB.unitVideo.id(unit) -> "unit-N"                                                  PURE
 *   EB.unitVideo.descriptors(videos, pages) -> virtual page descriptors                PURE
 *   EB.unitVideo.lessonsFor(toc, page) -> [{n, title, page}]  (n null: progress test)  PURE
 *   EB.unitVideo.formatTime(seconds) -> "1:05"                                         PURE
 *   EB.unitVideo.titleSize(title) -> em   (long titles smaller, always one line)       PURE
 *
 * Descriptor extras: `solo` (pages.js: the page is always shown alone, also in the two-page
 * layout: "always a separate sheet, one page before the lessons"), and for
 * reader.js `group` (the unit's first page: the page belongs to that unit in the contents drawer)
 * and `tocTitle` (its entry there).
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  var UNAVAILABLE = 'Video unavailable';
  var TOC_TITLE = 'Intro video';

  /* ---------- pure helpers ---------- */

  function id(unit) { return 'unit-' + unit; }

  function formatTime(sec) {
    var s = Math.round(Number(sec));
    if (!isFinite(s) || s < 0) s = 0;
    var r = s % 60;
    return Math.floor(s / 60) + ':' + (r < 10 ? '0' : '') + r;
  }

  // The title always stays on one line: long titles are set smaller (em; the page is 100em wide).
  function titleSize(title) {
    return Math.round(Math.min(8.6, 140 / Math.max(1, String(title || '').length)) * 100) / 100;
  }

  // The same for the question in its box (77em wide).
  function questionSize(text) {
    return Math.round(Math.min(3.7, 130 / Math.max(1, String(text || '').length)) * 100) / 100;
  }

  function valid(v) {
    return !!v && typeof v.unit === 'number' && typeof v.page === 'number' && typeof v.src === 'string' &&
      v.src !== '' && typeof v.title === 'string' && v.title !== '';
  }

  // The lessons of the unit that starts on `page`: toc entries of level 2 up to the next unit.
  function lessonsFor(toc, page) {
    var out = [], inside = false, m;
    (toc || []).forEach(function (item) {
      if (item.level === 1) { inside = item.page === page && /^UNIT\s+\d+$/i.test(item.title || ''); return; }
      if (!inside || item.level !== 2) return;
      var t = String(item.title || '').trim();
      if ((m = /^UNIT\s+\d+\.\s*Lesson\s+(\d+)\.\s*(.+)$/i.exec(t))) out.push({ n: Number(m[1]), title: m[2], page: item.page });
      else out.push({ n: null, title: t.replace(/^UNIT\s+\d+\.\s*/i, ''), page: item.page });
    });
    return out;
  }

  function descriptors(videos, pages) {
    var byN = {}, ref = null, seen = {}, out = [];
    (pages || []).forEach(function (p) { byN[p.n] = p; });
    (videos || []).forEach(function (v) {
      if (!valid(v) || seen[v.unit] || !byN[v.page] || !byN[v.page - 1]) return;
      seen[v.unit] = 1;
      ref = byN[v.page];
      out.push({
        id: id(v.unit), after: v.page - 1, w: ref.w, h: ref.h, label: 'Unit ' + v.unit + ' video',
        group: v.page, tocTitle: TOC_TITLE, solo: true, video: v, render: renderer(v)
      });
    });
    return out;
  }

  var api = EB.unitVideo = {
    id: id, formatTime: formatTime, titleSize: titleSize, questionSize: questionSize, lessonsFor: lessonsFor, descriptors: descriptors,
    open: function () { return false; }, close: function () {},
    UNAVAILABLE: UNAVAILABLE, TOC_TITLE: TOC_TITLE
  };
  if (typeof module !== 'undefined') module.exports = api;

  /* ---------- the page ---------- */

  function make(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function playIcon() {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', 'M8.6 5.2v13.6a.8.8 0 0 0 1.22.68l10.9-6.8a.8.8 0 0 0 0-1.36L9.82 4.52A.8.8 0 0 0 8.6 5.2z');
    s.appendChild(p);
    return s;
  }

  function reducedMotion() {
    return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function lessonTitle(raw) {
    var f = EB.reader && EB.reader.titleCase;
    return f ? f(raw) : raw;
  }

  function page(v) {
    var B = root.BOOK || {};
    var el = make('div', 'eb-uv');
    el.style.setProperty('--uv-c', v.color || '#7b4fa0');
    el.style.setProperty('--uv-a', v.accent || '#f7b572');

    el.appendChild(make('div', 'eb-uv-ghost', String(v.unit))).setAttribute('aria-hidden', 'true');

    var head = make('header', 'eb-uv-head');
    var kick = make('p', 'eb-uv-kicker');
    kick.appendChild(make('span', '', 'Unit ' + v.unit));
    head.appendChild(kick);
    var title = make('h2', 'eb-uv-title', v.title);
    title.style.fontSize = titleSize(v.title) + 'em';
    head.appendChild(title);
    head.appendChild(make('p', 'eb-uv-lead', 'Watch the introduction to the unit'));
    el.appendChild(head);

    var poster = make('button', 'eb-uv-poster');
    poster.type = 'button';
    poster.setAttribute('aria-label', 'Play the video: Unit ' + v.unit + ', ' + v.title +
      (v.duration ? ' (' + formatTime(v.duration) + ')' : ''));
    if (v.poster) {
      var img = make('img');
      img.src = v.poster;
      img.alt = '';
      img.draggable = false;
      img.decoding = 'async';
      poster.appendChild(img);
    }
    poster.appendChild(make('span', 'eb-uv-shade'));
    var play = make('span', 'eb-uv-play');
    play.appendChild(playIcon());
    poster.appendChild(play);
    var chip = make('span', 'eb-uv-chip');
    chip.appendChild(playIcon());
    chip.appendChild(make('span', '', 'Video'));
    poster.appendChild(chip);
    if (v.duration) poster.appendChild(make('span', 'eb-uv-time', formatTime(v.duration)));
    poster.appendChild(make('span', 'eb-uv-cta', 'Watch the video'));
    poster.addEventListener('click', function () { open(v.unit, poster); });
    el.appendChild(poster);

    if (v.values && v.values.length) {
      var vals = make('ul', 'eb-uv-values');
      vals.setAttribute('aria-label', 'Values of the unit');
      v.values.forEach(function (w) { vals.appendChild(make('li', '', w)); });
      el.appendChild(vals);
    }

    if (v.question) {
      var ask = make('div', 'eb-uv-ask');
      ask.appendChild(make('p', 'eb-uv-ask-label', 'Talk about it'));
      var q = make('p', 'eb-uv-ask-text', v.question);
      q.style.fontSize = questionSize(v.question) + 'em';
      ask.appendChild(q);
      el.appendChild(ask);
    }

    var lessons = lessonsFor(B.toc, v.page);
    if (lessons.length) {
      var box = make('nav', 'eb-uv-lessons');
      box.setAttribute('aria-label', 'Lessons of Unit ' + v.unit);
      box.appendChild(make('h3', '', 'In this unit'));
      var list = make('ol');
      lessons.forEach(function (ls) {
        var li = make('li');
        var b = make('button', 'eb-uv-lesson');
        b.type = 'button';
        b.appendChild(make('span', 'eb-uv-lesson-n', ls.n == null ? '✓' : String(ls.n)));
        b.appendChild(make('span', 'eb-uv-lesson-t', lessonTitle(ls.title)));
        b.appendChild(make('span', 'eb-uv-lesson-p', String(ls.page)));
        b.setAttribute('aria-label', (ls.n == null ? '' : 'Lesson ' + ls.n + ': ') + lessonTitle(ls.title) + ', page ' + ls.page);
        b.addEventListener('click', function () { if (EB.reader) EB.reader.goTo(ls.page); });
        li.appendChild(b);
        list.appendChild(li);
      });
      box.appendChild(list);
      el.appendChild(box);
    }

    var foot = make('footer', 'eb-uv-foot');
    if (B.credit && B.credit.text) foot.appendChild(make('span', '', B.credit.text));
    el.appendChild(foot);
    return el;
  }

  function renderer(v) {
    return function render(container, opts) {
      var el = page(v);
      if (!(opts && opts.still) && !reducedMotion()) el.classList.add('is-enter');
      container.appendChild(el);
      return el;
    };
  }

  if (typeof document === 'undefined') return;   // Node: helpers only

  /* ---------- the player window ---------- */

  var modal = null;     // {el, video, trigger, addedClass}

  function find(unit) {
    var list = (root.BOOK && root.BOOK.unitVideos) || [];
    for (var i = 0; i < list.length; i++) if (valid(list[i]) && list[i].unit === unit) return list[i];
    return null;
  }

  function close() {
    if (!modal) return;
    var m = modal;
    modal = null;
    document.removeEventListener('keydown', onKey, true);
    try { m.video.pause(); m.video.removeAttribute('src'); m.video.load(); } catch (e) { /* already gone */ }
    if (m.el.parentNode) m.el.parentNode.removeChild(m.el);
    if (m.addedClass) document.body.classList.remove('eb-modal-open');
    if (m.trigger && document.contains(m.trigger) && m.trigger.focus) m.trigger.focus();
  }

  function onKey(e) {
    if (!modal) return;
    if (e.key === 'Escape') {
      if (document.fullscreenElement || document.webkitFullscreenElement) return;   // the browser leaves full screen first
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {       // keep the focus inside the window
      var items = [modal.closeBtn, modal.video];
      var i = items.indexOf(document.activeElement);
      e.preventDefault();
      items[(i + (e.shiftKey ? items.length - 1 : 1)) % items.length].focus();
    }
  }

  function open(unit, trigger) {
    var v = find(unit);
    if (!v) return false;
    close();
    if (EB.player && EB.player.pause) { try { EB.player.pause(); } catch (e) { /* no sound playing */ } }

    var wrap = make('div', 'eb-uv-modal');
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', 'Video: Unit ' + v.unit + ', ' + v.title);
    wrap.style.setProperty('--uv-c', v.color || '#7b4fa0');
    wrap.style.setProperty('--uv-a', v.accent || '#f7b572');

    var box = make('div', 'eb-uv-box');
    var bar = make('div', 'eb-uv-bar');
    var name = make('p', 'eb-uv-name');
    name.appendChild(make('span', 'eb-uv-name-k', 'Unit ' + v.unit));
    name.appendChild(make('span', 'eb-uv-name-t', v.title));
    bar.appendChild(name);
    var x = make('button', 'eb-uv-close');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close the video');
    x.textContent = '×';
    bar.appendChild(x);
    box.appendChild(bar);

    var frame = make('div', 'eb-uv-frame');
    var video = make('video', 'eb-uv-video');
    video.controls = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.preload = 'auto';
    if (v.poster) video.poster = v.poster;
    video.setAttribute('controlslist', 'nodownload');
    frame.appendChild(video);
    var err = make('p', 'eb-uv-error', UNAVAILABLE);
    err.hidden = true;
    frame.appendChild(err);
    box.appendChild(frame);
    wrap.appendChild(box);

    video.addEventListener('error', function () {
      err.hidden = false;
      video.hidden = true;
    });
    x.addEventListener('click', close);
    wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });

    var added = !document.body.classList.contains('eb-modal-open');
    if (added) document.body.classList.add('eb-modal-open');
    document.body.appendChild(wrap);
    modal = { el: wrap, video: video, closeBtn: x, trigger: trigger || null, addedClass: added };
    document.addEventListener('keydown', onKey, true);

    video.src = v.src;
    video.focus();
    var p;
    try { p = video.play(); } catch (e) { p = null; }
    if (p && p.catch) p.catch(function () { /* autoplay refused: the controls are there */ });
    return true;
  }

  api.open = function (unit) { return open(Number(unit), null); };
  api.close = close;

  var B = root.BOOK;
  if (B && B.unitVideos) EB.extraPages = (EB.extraPages || []).concat(descriptors(B.unitVideos, B.pages));
})(typeof window !== 'undefined' ? window : globalThis);
