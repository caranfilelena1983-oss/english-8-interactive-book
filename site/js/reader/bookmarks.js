/* EB.bookmarks — top-bar bookmark button + jump list. Stored at "bookmarks" (sorted printed pages).
 *
 * The top-bar button only opens and closes the list (it never adds or removes a bookmark); its
 * icon is filled when the left-most visible page is bookmarked. The list's first row is the
 * toggle for that page ("Bookmark this page (p. N)" / "Remove bookmark on p. N"), then one row
 * per bookmark (jump, x). Focus moves to the first button when the list opens.
 *   toggleBookmark(list, page) -> number[]     PURE (sorted, no duplicates, input untouched)
 *   hereRow(list, page) -> {page, on, text} | null   PURE (the toggle row; null: no page shown)
 *   herePage(view) -> number | null           PURE (first printed page shown; the title page has none)
 *   lessonForPage(toc, page) -> string         PURE (title of the lesson containing the page, or '')
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};

  function toggleBookmark(list, page) {
    var seen = {}, out = [], had = false;
    (list || []).forEach(function (p) {
      if (p === page) { had = true; return; }
      if (!seen[p]) { seen[p] = 1; out.push(p); }
    });
    if (!had) out.push(page);
    return out.sort(function (a, b) { return a - b; });
  }

  function lessonForPage(toc, page) {
    var found = '', top = null;
    (toc || []).forEach(function (t, i) {
      if (t.page > page) return;
      if (t.level === 2) {
        var next = null;
        for (var j = i + 1; j < toc.length; j++) { if (toc[j].page > t.page) { next = toc[j]; break; } }
        if (!next || page < next.page) found = t.title;
      }
      if (t.level === 1) top = t;
    });
    return found;
  }

  function hereRow(list, page) {
    if (page == null) return null;
    var on = (list || []).indexOf(page) >= 0;
    return { page: page, on: on, text: on ? 'Remove bookmark on p. ' + page : 'Bookmark this page (p. ' + page + ')' };
  }

  function herePage(view) {
    var v = (view || []).filter(function (p) { return typeof p === 'number'; });
    return v.length ? v[0] : null;
  }

  var api = EB.bookmarks = { toggleBookmark: toggleBookmark, lessonForPage: lessonForPage, hereRow: hereRow,
    herePage: herePage };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof document === 'undefined') return;

  var list = [], btn, pop, open = false;
  var toc = (root.BOOK && root.BOOK.toc) || [];

  function load() {
    var v = EB.store ? EB.store.get('bookmarks', []) : [];
    list = (Array.isArray(v) ? v : []).filter(function (p) { return typeof p === 'number'; });
  }
  function save() { if (EB.store) EB.store.set('bookmarks', list); }
  function here() { return herePage(EB.reader.current()); }

  function shortTitle(t) {   // "UNIT 1. Lesson 2. WHAT SHOULD I WEAR?" -> "Unit 1 · Lesson 2"
    var m = /^UNIT (\d+)\.\s*Lesson (\d+)/i.exec(t);
    return m ? 'Unit ' + m[1] + ' \u00b7 Lesson ' + m[2] : t;
  }
  function lessonLine(p) {
    var t = lessonForPage(toc, p);
    if (!t) return '';
    var name = t.replace(/^.*?Lesson \d+\.\s*/i, '');
    var low = name.toLowerCase().replace(/(^|[\s(-])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); });
    return shortTitle(t) + (name !== t ? ' \u2013 ' + low : '');
  }

  function renderIcon() {
    var p = here(), on = p !== null && list.indexOf(p) >= 0;
    btn.classList.toggle('is-on', on);
    btn.title = on ? 'Bookmarks (this page is bookmarked)' : 'Bookmarks';
    btn.setAttribute('aria-label', btn.title);
  }

  function renderList() {
    pop.textContent = '';
    var h = document.createElement('div');
    h.className = 'eb-bm-head';
    h.textContent = 'Bookmarks';
    pop.appendChild(h);
    var row0 = hereRow(list, here());
    if (row0) {
      var tg = document.createElement('button');
      tg.type = 'button';
      tg.className = 'eb-bm-toggle' + (row0.on ? ' is-on' : '');
      tg.textContent = row0.text;
      tg.setAttribute('aria-pressed', row0.on ? 'true' : 'false');
      tg.addEventListener('click', function () {
        list = toggleBookmark(list, row0.page);
        save();
        renderList();
        renderIcon();
        var again = pop.querySelector('.eb-bm-toggle');
        if (again) again.focus();
      });
      pop.appendChild(tg);
    }
    if (!list.length) {
      var e = document.createElement('p');
      e.className = 'eb-bm-empty';
      e.textContent = 'No bookmarks yet.';
      pop.appendChild(e);
    }
    list.forEach(function (p) {
      var row = document.createElement('div');
      row.className = 'eb-bm-row';
      var go = document.createElement('button');
      go.type = 'button';
      go.className = 'eb-bm-go';
      var num = document.createElement('b');
      num.textContent = 'p. ' + p;
      var sub = document.createElement('span');
      sub.textContent = lessonLine(p);
      go.appendChild(num);
      go.appendChild(sub);
      go.addEventListener('click', function () { EB.reader.goTo(p); setOpen(false); });
      var rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'eb-bm-rm';
      rm.textContent = '\u00d7';
      rm.title = 'Remove bookmark';
      rm.setAttribute('aria-label', 'Remove bookmark on page ' + p);
      rm.addEventListener('click', function () {
        list = toggleBookmark(list, p); save(); renderList(); renderIcon();
        var first = pop.querySelector('button');
        if (first) first.focus();
      });
      row.appendChild(go);
      row.appendChild(rm);
      pop.appendChild(row);
    });
  }

  function setOpen(o) {
    open = o;
    pop.hidden = !o;
    btn.setAttribute('aria-expanded', o ? 'true' : 'false');
    if (o) {
      renderList();
      var first = pop.querySelector('button');
      if (first) first.focus();
    }
  }

  function init() {
    btn = document.getElementById('eb-bookmark');
    if (!btn || !EB.reader || !EB.reader.onPageChange) return;
    load();
    pop = document.createElement('div');
    pop.className = 'eb-bm-pop';
    pop.id = 'eb-bm-pop';
    pop.hidden = true;
    document.body.appendChild(pop);
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-controls', 'eb-bm-pop');
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', function () {
      setOpen(!open);
    });
    document.addEventListener('pointerdown', function (e) {
      if (open && !pop.contains(e.target) && !btn.contains(e.target)) setOpen(false);
    });
    document.addEventListener('keydown', function (e) {
      // Not when another layer already took this Esc, or an activity window is open (D5).
      if (!open || e.key !== 'Escape' || e.defaultPrevented || document.body.classList.contains('eb-modal-open')) return;
      e.preventDefault();
      setOpen(false);
      btn.focus();
    });
    EB.reader.onPageChange(function () { renderIcon(); if (open) renderList(); });
  }
  init();
})(typeof window !== 'undefined' ? window : globalThis);
