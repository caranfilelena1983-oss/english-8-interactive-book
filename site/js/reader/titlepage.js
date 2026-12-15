/* EB.titlePage — the adaptation's title page: two HTML pages right after the cover
 * ("title-a": title, author card, brief description; "title-b": problem identification and
 * curriculum alignment, original textbook and copyright). Text: BOOK.titlepage, built verbatim
 * from content/titlepage.json by tools/build_data.py (the owner's words; nothing is reworded here).
 *
 * The pages join the reader through EB.extraPages (read by reader.js at start; see pages.js), so
 * this file loads BEFORE reader.js. Each page is a `.eb-page[data-page="title-a"]` like any other:
 * zoom, spreads, page turns and ink work; the credit line is left off (the author card says it).
 * render(container, {still}) appends ONE root (.eb-tp) sized in em; the reader sets its font-size
 * to 1 % of the page width, so the whole page scales with the book. Without `still` the parts rise
 * in once (600 ms, none under prefers-reduced-motion); page-turn copies are drawn `still`.
 * All text goes in with textContent.
 *
 * Teacher questionnaire: page B opens (right under its running head) with a wide navy banner button when
 * BOOK.feedback = {buttonLabel, formUrl} exists (tools/build_data.py, from content/feedback.json).
 * Click -> window.open(formUrl, "_blank", "noopener") (works from file://; offline, the browser
 * shows its own page). No https formUrl yet -> a bilingual toast. The form and the report e-mail
 * are made by tools/feedback/feedback.gs (Google Apps Script).
 *
 *   parseBadge("Level A 2.4 | Form 8") -> {level, letter, num, form} | null   PURE
 *   splitTitle("ENGLISH 8") -> {word, num}                                   PURE
 *   splitName("Mrs ELENA CARANFIL") -> {pre, name}                           PURE
 *   sectionsFor(tp, "a"|"b") -> sections                                     PURE
 *   descriptors(tp, BOOK.pages, BOOK.feedback) -> [{id, after, w, h, label, render}]
 *                                                                            PURE (render needs a DOM)
 *   splitBilingual("Русский / Română") -> ["Русский", "Română"]              PURE
 *   feedbackAction(BOOK.feedback) -> {kind: "open", url} | {kind: "toast", text}   PURE
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};

  var LABEL = 'Title page';
  var FEEDBACK_KICKER = 'For teachers';
  var FEEDBACK_HINT = 'Please evaluate the resource before using it in class · about 5 minutes';
  var FEEDBACK_GO = 'Open';
  var FEEDBACK_NO_URL = 'The questionnaire link is not set up yet';
  var TOAST_MS = 3200;

  function parseBadge(s) {
    var m = /^\s*(\S+)\s+(\S+)\s+(\S+)\s*\|\s*(.+?)\s*$/.exec(String(s || ''));
    return m ? { level: m[1], letter: m[2], num: m[3], form: m[4] } : null;
  }

  function splitTitle(s) {
    var m = /^(.*\S)\s+(\d+)$/.exec(String(s || '').trim());
    return m ? { word: m[1], num: m[2] } : { word: String(s || '').trim(), num: '' };
  }

  function splitName(s) {
    var m = /^(Mrs|Mr|Ms|Miss|Dr)\.?\s+(.+)$/.exec(String(s || '').trim());
    return m ? { pre: m[1], name: m[2] } : { pre: '', name: String(s || '').trim() };
  }

  function splitBilingual(s) {
    var t = String(s == null ? '' : s);
    var i = t.indexOf(' / ');
    return i < 0 ? [t] : [t.slice(0, i), t.slice(i + 3)];
  }

  function feedbackAction(fb) {
    var url = fb && typeof fb.formUrl === 'string' ? fb.formUrl.trim() : '';
    if (/^https:\/\/\S+$/i.test(url)) return { kind: 'open', url: url };
    return { kind: 'toast', text: FEEDBACK_NO_URL };
  }

  function sectionsFor(tp, page) {
    return ((tp && tp.sections) || []).filter(function (s) { return s.page === page; });
  }

  /* ---------------- DOM ---------------- */

  function make(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function badge(text) {
    var b = parseBadge(text);
    var el = make('div', 'eb-tp-badge');
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', text);
    if (!b) { el.textContent = text; return el; }
    el.appendChild(make('span', 'eb-tp-badge-level', b.level));
    el.appendChild(make('span', 'eb-tp-badge-letter', b.letter));
    var side = make('span', 'eb-tp-badge-side');
    side.appendChild(make('span', 'eb-tp-badge-num', b.num));
    side.appendChild(make('span', 'eb-tp-badge-form', b.form));
    el.appendChild(side);
    return el;
  }

  function blocks(list, into) {
    (list || []).forEach(function (b) {
      if (b.p != null) into.appendChild(make('p', 'eb-tp-p', b.p));
      else if (b.h != null) into.appendChild(make('h4', 'eb-tp-h', b.h));
      else if (b.ul) {
        var ul = make('ul', 'eb-tp-ul');
        b.ul.forEach(function (t) { ul.appendChild(make('li', '', t)); });
        into.appendChild(ul);
      } else if (b.dl) {
        var dl = make('dl', 'eb-tp-dl');
        b.dl.forEach(function (row) {
          dl.appendChild(make('dt', '', row[0]));
          dl.appendChild(make('dd', '', row[1]));
        });
        into.appendChild(dl);
      }
    });
  }

  function section(s) {
    var el = make('section', 'eb-tp-sec eb-tp-sec-' + (s.id || 'x'));
    el.appendChild(make('h3', 'eb-tp-sec-head', s.heading));
    var body = make('div', 'eb-tp-sec-body');
    blocks(s.blocks, body);
    el.appendChild(body);
    return el;
  }

  // Line-art echo of the cover's bridge: two towers and the cable arcs, very faint on the peach.
  function heroArt() {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'eb-tp-art');
    svg.setAttribute('viewBox', '0 0 100 48');
    svg.setAttribute('preserveAspectRatio', 'xMidYMax slice');
    svg.setAttribute('aria-hidden', 'true');
    function add(tag, attrs) {
      var e = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
      svg.appendChild(e);
      return e;
    }
    add('circle', { cx: '82', cy: '13', r: '17', class: 'eb-tp-sun' });
    add('circle', { cx: '82', cy: '13', r: '24', class: 'eb-tp-sun-ring' });
    var cables = 'M-2 41 Q 16 46 30 22 Q 50 44 70 22 Q 84 46 102 41';
    add('path', { d: cables, class: 'eb-tp-cable' });
    add('path', { d: 'M-2 43 Q 16 47.5 30 26 Q 50 46 70 26 Q 84 47.5 102 43', class: 'eb-tp-cable eb-tp-cable-2' });
    add('path', { d: 'M28 48 V20 h4 V48 M68 48 V20 h4 V48', class: 'eb-tp-tower' });
    add('path', { d: 'M-2 45.2 H102', class: 'eb-tp-deck' });
    return svg;
  }

  function pageA(tp) {
    var r = make('div', 'eb-tp eb-tp-a');

    var hero = make('header', 'eb-tp-hero');
    hero.appendChild(heroArt());
    var t = splitTitle(tp.title);
    var h1 = make('h1', 'eb-tp-title');
    h1.setAttribute('aria-label', tp.title);
    h1.appendChild(make('span', 'eb-tp-title-word', t.word));
    if (t.num) h1.appendChild(make('span', 'eb-tp-title-num', t.num));
    var row = make('div', 'eb-tp-titlerow');
    row.appendChild(h1);
    row.appendChild(badge(tp.badge));
    hero.appendChild(row);
    hero.appendChild(make('p', 'eb-tp-sub', tp.subtitle));
    hero.appendChild(make('p', 'eb-tp-tagline', tp.tagline));
    r.appendChild(hero);

    var a = tp.author || {};
    var card = make('section', 'eb-tp-author');
    var fig = make('figure', 'eb-tp-photo');
    var img = make('img');
    img.src = a.photo;
    img.alt = a.photoAlt || '';
    img.draggable = false;
    img.decoding = 'async';
    fig.appendChild(img);
    card.appendChild(fig);
    var who = make('div', 'eb-tp-who');
    who.appendChild(make('p', 'eb-tp-by', a.by));
    var nm = splitName(a.name);
    var h2 = make('h2', 'eb-tp-name');
    h2.setAttribute('aria-label', a.name);
    if (nm.pre) h2.appendChild(make('span', 'eb-tp-name-pre', nm.pre));
    h2.appendChild(make('span', 'eb-tp-name-main', nm.name));
    who.appendChild(h2);
    var roles = make('ul', 'eb-tp-roles');
    (a.roles || []).forEach(function (x) { roles.appendChild(make('li', '', x)); });
    who.appendChild(roles);
    card.appendChild(who);
    var dl = make('dl', 'eb-tp-details');
    (a.details || []).forEach(function (d) {
      var item = make('div', 'eb-tp-detail');
      item.appendChild(make('dt', '', d.label));
      var dd = make('dd');
      (d.lines || []).forEach(function (line) { dd.appendChild(make('span', '', line)); });
      item.appendChild(dd);
      dl.appendChild(item);
    });
    card.appendChild(dl);
    r.appendChild(card);

    sectionsFor(tp, 'a').forEach(function (s) { r.appendChild(section(s)); });
    return r;
  }

  function pageB(tp, fb) {
    var r = make('div', 'eb-tp eb-tp-b');
    var head = make('header', 'eb-tp-runner');
    head.appendChild(make('span', 'eb-tp-runner-title', tp.title));
    head.appendChild(make('span', 'eb-tp-runner-sub', tp.subtitle));
    r.appendChild(head);
    // the questionnaire comes first, where a teacher opening the book sees it at once
    if (fb && fb.buttonLabel) r.appendChild(feedbackBlock(fb));
    sectionsFor(tp, 'b').forEach(function (s) { r.appendChild(section(s)); });
    return r;
  }

  /* ---- teacher feedback ---- */

  // Speech bubble with a star: drawn on a 24-unit grid, white on the button's navy.
  function feedbackIcon() {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'eb-tp-fb-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    function add(tag, attrs) {
      var e = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
      svg.appendChild(e);
    }
    add('path', { class: 'eb-tp-fb-bubble',
      d: 'M5.5 3.5h13a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-7.2l-4.6 3.6a.6.6 0 0 1-1-.47V17.5h-.2a3 3 0 0 1-3-3v-8a3 3 0 0 1 3-3z' });
    add('path', { class: 'eb-tp-fb-star',
      d: 'M12 6.4l1.32 2.68 2.96.43-2.14 2.08.5 2.94L12 13.15l-2.64 1.38.5-2.94-2.14-2.08 2.96-.43z' });
    return svg;
  }

  var toastEl = null, toastTimer = null;
  function hideToastNow() {
    clearTimeout(toastTimer);
    toastTimer = null;
    if (toastEl) toastEl.classList.remove('is-on');
  }
  function toast(text) {
    var host = document.getElementById('eb-stage') || document.body;
    if (!toastEl) {
      toastEl = make('div', 'eb-toast eb-tp-fb-toast');
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
    }
    if (toastEl.parentNode !== host) host.appendChild(toastEl);
    toastEl.textContent = text;
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToastNow, TOAST_MS);
  }

  function openFeedback(fb) {
    var act = feedbackAction(fb);
    if (act.kind === 'open') root.open(act.url, '_blank', 'noopener');
    else toast(act.text);
  }

  function feedbackBlock(fb) {
    var wrap = make('div', 'eb-tp-fb');
    var btn = make('button', 'eb-tp-fb-btn');
    btn.setAttribute('type', 'button');
    btn.setAttribute('aria-label', fb.buttonLabel);
    var badge = make('span', 'eb-tp-fb-badge');
    badge.appendChild(feedbackIcon());
    btn.appendChild(badge);
    var text = make('span', 'eb-tp-fb-text');
    text.appendChild(make('span', 'eb-tp-fb-kicker', FEEDBACK_KICKER));
    var label = make('span', 'eb-tp-fb-label');
    var parts = splitBilingual(fb.buttonLabel);
    label.appendChild(make('span', 'eb-tp-fb-ru', parts[0]));
    if (parts.length > 1) {
      label.appendChild(make('span', 'eb-tp-fb-sep', '/'));
      label.appendChild(make('span', 'eb-tp-fb-ro', parts[1]));
    }
    text.appendChild(label);
    text.appendChild(make('span', 'eb-tp-fb-hint', FEEDBACK_HINT));
    btn.appendChild(text);
    btn.appendChild(make('span', 'eb-tp-fb-go', FEEDBACK_GO));
    btn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      openFeedback(fb);
    });
    wrap.appendChild(btn);
    return wrap;
  }

  function reducedMotion() {
    return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function renderer(tp, which, fb) {
    return function render(container, opts) {
      var el = which === 'a' ? pageA(tp) : pageB(tp, fb);
      if (!(opts && opts.still) && !reducedMotion()) el.classList.add('is-enter');
      container.appendChild(el);
      return el;
    };
  }

  function descriptors(tp, pages, fb) {
    if (!tp) return [];
    var ref = null;
    (pages || []).forEach(function (p) { if (p.n === 1 || (!ref && p.n === 0)) ref = p; });
    var w = ref ? ref.w : 1575, h = ref ? ref.h : 2048;
    return [
      { id: 'title-a', after: 0, w: w, h: h, label: LABEL, render: renderer(tp, 'a') },
      { id: 'title-b', after: 'title-a', w: w, h: h, label: LABEL, render: renderer(tp, 'b', fb) }
    ];
  }

  var api = EB.titlePage = {
    parseBadge: parseBadge, splitTitle: splitTitle, splitName: splitName,
    sectionsFor: sectionsFor, descriptors: descriptors,
    splitBilingual: splitBilingual, feedbackAction: feedbackAction,
    FEEDBACK_HINT: FEEDBACK_HINT, FEEDBACK_NO_URL: FEEDBACK_NO_URL, FEEDBACK_KICKER: FEEDBACK_KICKER,
    _hideToastNow: hideToastNow
  };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof document === 'undefined') return;

  var B = root.BOOK;
  if (B && B.titlepage) EB.extraPages = (EB.extraPages || []).concat(descriptors(B.titlepage, B.pages, B.feedback));
})(typeof window !== 'undefined' ? window : globalThis);
