/* EB.evaluation — the teachers' final evaluation at the end of the book.
 *
 * Data: BOOK.feedbackFinal (tools/build_data.py, from content/feedback-final.json): the texts of
 * the questionnaire, its rating scale, `formUrl` (the Google Form, made by tools/feedback/feedback.gs
 * with setupFinal) and `entries` ({item id: "entry.123"}, read from the live form by
 * tools/feedback/form_entries.py).
 *
 * The questionnaire itself is laid out on full book pages after the last printed page
 * ("final-evaluation", "final-evaluation-2", ...; fb.pages says which blocks go on which page):
 * the letter to the teachers and the assessment scale, sliders 1-10 (with N/A for the single
 * ratings), each competence rated before AND after the implementation in one card with the
 * observed progress, the bar chart before/after that redraws as the sliders move, and the send
 * panel. All pages share the same answers, kept on this device (EB.store "final-evaluation").
 * "Open full screen" on the first page shows the same questionnaire in a window (small screens).
 * "Send" opens the Google Form in a new tab with every answer filled in; the teacher checks
 * them and presses Submit there (nothing is sent without that click, nothing is lost silently).
 *
 *   EB.evaluation.items(fb) -> [{id, kind, title, help, section, prepost?, noNA?}]   PURE
 *   EB.evaluation.optionText(scale, v) -> the form's choice text for a rating          PURE
 *   EB.evaluation.progress(before, after) -> {value, text, sign} | null                 PURE
 *   EB.evaluation.missing(fb, answers) -> [label]   required answers still empty        PURE
 *   EB.evaluation.prefillUrl(fb, answers) -> URL of the filled-in Google Form | ''      PURE
 *   EB.evaluation.descriptors(fb, pages) -> virtual page descriptors                    PURE
 *   EB.evaluation.open() / close()
 */
(function (root) {
  'use strict';
  var EB = root.EB = root.EB || {};
  var ID = 'final-evaluation';
  var STORE_KEY = 'final-evaluation';
  var LABEL = 'Final evaluation';
  var T = {
    kicker: 'For teachers · at the end of the school year',
    open: 'Open the questionnaire',
    hint: 'About 7 minutes · your answers are sent through Google Forms',
    send: 'Send my answers',
    clear: 'Clear my answers',
    noUrl: 'The questionnaire link is not set up yet. Your answers are kept on this device.',
    sent: 'A Google Form has opened in a new tab with your answers filled in. Please check them and press “Submit” there.',
    missing: 'Please answer: ',
    notRated: 'not rated',
    district: 'District',
    name: 'Your name (optional)',
    comment: 'Comments and suggestions (optional)',
    competences: 'Specific competences evaluated before and after',
    close: 'Close the questionnaire',
    points: function (n) { return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n) + (Math.abs(n) === 1 ? ' point' : ' points'); }
  };

  /* ---------- pure helpers ---------- */

  function scaleOf(fb) {
    var s = (fb && fb.scale) || {};
    return { min: s.min || 1, max: s.max || 10, low: s.low || '', high: s.high || '', na: s.na || 'N/A',
      naText: s.naText || '' };
  }

  function wordsOf(fb) {
    var p = (fb && fb.prepost) || {};
    return { before: p.before || 'Before implementation', after: p.after || 'After implementation',
      progress: p.progress || 'Observed progress', chart: p.chart || 'Comparative Competence Development' };
  }

  // The answerable items in form order; a before/after question gives two (<id>_before, <id>_after),
  // exactly as tools/feedback/feedback.gs builds the Google Form.
  function items(fb) {
    var out = [], section = '', w = wordsOf(fb);
    ((fb && fb.fields) || []).concat((fb && fb.questions) || []).forEach(function (it) {
      if (it.kind === 'section') { section = it.title; return; }
      if (it.kind === 'prepost') {
        out.push({ id: it.id + '_before', kind: 'scale', noNA: true, prepost: it.id, side: 'before',
          title: it.title + ' — ' + w.before, short: it.short, section: section, required: true });
        out.push({ id: it.id + '_after', kind: 'scale', noNA: true, prepost: it.id, side: 'after',
          title: it.title + ' — ' + w.after, short: it.short, section: section, required: true });
        return;
      }
      out.push({ id: it.id, kind: it.kind, title: it.title, short: it.short, section: section,
        options: it.options, required: it.required !== undefined ? !!it.required : true });
    });
    return out;
  }

  function optionText(scale, v) {
    var s = scale;
    if (v === s.na) return s.naText ? s.na + ' — ' + s.naText : s.na;
    var n = Number(v);
    if (n === s.min && s.low) return n + ' — ' + s.low;
    if (n === s.max && s.high) return n + ' — ' + s.high;
    return String(n);
  }

  function isRating(v, s) {
    return typeof v === 'number' && v === Math.round(v) && v >= s.min && v <= s.max;
  }

  function progress(before, after) {
    if (typeof before !== 'number' || typeof after !== 'number') return null;
    var d = after - before;
    return { value: d, text: T.points(d), sign: d > 0 ? 'up' : d < 0 ? 'down' : 'same' };
  }

  function answered(it, v, s) {
    if (it.kind === 'scale') return isRating(v, s) || (!it.noNA && v === s.na);
    return typeof v === 'string' && v.trim() !== '';
  }

  function missing(fb, answers) {
    var s = scaleOf(fb), a = answers || {};
    return items(fb).filter(function (it) { return it.required && !answered(it, a[it.id], s); })
      .map(function (it) {
        if (it.prepost) return it.short + ' (' + (it.side === 'before' ? wordsOf(fb).before : wordsOf(fb).after).toLowerCase() + ')';
        return it.short || it.title;
      });
  }

  function prefillUrl(fb, answers) {
    var url = fb && typeof fb.formUrl === 'string' ? fb.formUrl.trim() : '';
    if (!/^https:\/\//.test(url)) return '';
    var s = scaleOf(fb), a = answers || {}, e = fb.entries || {}, parts = ['usp=pp_url'];
    items(fb).forEach(function (it) {
      var key = e[it.id], v = a[it.id];
      if (!key || !answered(it, v, s)) return;
      var text = it.kind === 'scale' ? optionText(s, v) : String(v).trim();
      parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(text));
    });
    return url.split('?')[0] + '?' + parts.join('&');
  }

  // The book pages of the questionnaire: fb.pages = [[block, ...], ...] (block = an item id of
  // fb.questions / fb.fields, or 'intro', 'who', 'chart', 'send'). Without fb.pages: one page.
  function plan(fb) {
    var p = fb && Array.isArray(fb.pages) && fb.pages.length ? fb.pages : [['intro', 'who', 'all', 'send']];
    return p.filter(function (x) { return Array.isArray(x) && x.length; });
  }

  function pageId(i) { return i === 0 ? ID : ID + '-' + (i + 1); }

  function descriptors(fb, pages) {
    if (!fb || !fb.formTitle || !pages || !pages.length) return [];
    var last = null;
    pages.forEach(function (p) { if (!last || p.n > last.n) last = p; });
    var all = plan(fb);
    return all.map(function (blocks, i) {
      return { id: pageId(i), after: i === 0 ? last.n : pageId(i - 1), w: last.w, h: last.h, label: LABEL,
        render: renderer(fb, blocks, i, all.length) };
    });
  }

  var api = EB.evaluation = {
    ID: ID, items: items, optionText: optionText, progress: progress, missing: missing,
    prefillUrl: prefillUrl, descriptors: descriptors, scaleOf: scaleOf, plan: plan, pageId: pageId, T: T,
    open: function () { return false; }, close: function () {}
  };
  if (typeof module !== 'undefined') module.exports = api;

  /* ---------- shared answers: every page and the window show the same answers ---------- */

  var answers = null;
  var watchers = [];   // [{el, fn}] — fn redraws el from `answers`

  function store() { return EB.store || { get: function (k, f) { return f; }, set: function () { return false; } }; }
  function state() {
    if (!answers) {
      var a = store().get(STORE_KEY, {});
      answers = a && typeof a === 'object' ? a : {};
    }
    return answers;
  }
  function watch(el, fn) { watchers.push({ el: el, fn: fn }); fn(); }
  function changed() {
    store().set(STORE_KEY, state());
    watchers = watchers.filter(function (w) { return typeof document === 'undefined' || document.contains(w.el); });
    watchers.forEach(function (w) { w.fn(); });
  }

  /* ---------- building blocks (the same on the pages and in the window) ---------- */

  function make(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function paragraphs(text) {
    return String(text || '').split(/\n\s*\n/).map(function (p) { return p.trim(); }).filter(Boolean);
  }

  function reducedMotion() {
    return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function stopKeys(el) { el.addEventListener('keydown', function (e) { e.stopPropagation(); }); }

  // A 1-10 slider: unset until touched (the thumb waits in the middle, greyed); N/A optional.
  function slider(fb, it, label, cls) {
    var s = scaleOf(fb);
    var wrap = make('div', 'eb-ev-rate' + (cls ? ' ' + cls : ''));
    var top = make('div', 'eb-ev-rate-top');
    top.appendChild(make('span', 'eb-ev-rate-label', label));
    var val = make('span', 'eb-ev-rate-val');
    top.appendChild(val);
    wrap.appendChild(top);
    var row = make('div', 'eb-ev-rate-row');
    var input = make('input', 'eb-ev-range');
    input.type = 'range';
    input.min = String(s.min);
    input.max = String(s.max);
    input.step = '1';
    input.setAttribute('aria-label', it.title);
    row.appendChild(input);
    var na = null;
    if (!it.noNA) {
      na = make('button', 'eb-ev-na', s.na);
      na.type = 'button';
      na.title = s.naText;
      row.appendChild(na);
    }
    wrap.appendChild(row);
    // 1, 5 and 10 right under their places on the track (the thumb's centre runs from one
    // thumb-radius to 100 % minus one radius)
    var ticks = make('div', 'eb-ev-ticks');
    ticks.setAttribute('aria-hidden', 'true');
    [s.min, Math.floor((s.min + s.max) / 2), s.max].forEach(function (v) {
      var t = make('span', '', String(v));
      t.style.setProperty('--f', String((v - s.min) / (s.max - s.min)));
      ticks.appendChild(t);
    });
    wrap.appendChild(ticks);

    function setV(v) { state()[it.id] = v; changed(); }
    input.addEventListener('input', function () { setV(Number(input.value)); });
    input.addEventListener('pointerup', function () { if (!isRating(state()[it.id], s)) setV(Number(input.value)); });
    stopKeys(input);
    if (na) na.addEventListener('click', function () { setV(state()[it.id] === s.na ? null : s.na); });
    watch(wrap, function () {
      var v = state()[it.id];
      var set = isRating(v, s);
      input.value = String(set ? v : Math.round((s.min + s.max) / 2));
      input.style.setProperty('--fill', (((set ? v : s.min) - s.min) / (s.max - s.min) * 100) + '%');
      wrap.classList.toggle('is-unset', !set && v !== s.na);
      wrap.classList.toggle('is-na', v === s.na);
      val.textContent = set ? v + '/' + s.max : v === s.na ? s.na : '—/' + s.max;
      input.setAttribute('aria-valuetext', set ? String(v) : v === s.na ? s.naText || s.na : T.notRated);
      if (na) na.setAttribute('aria-pressed', v === s.na ? 'true' : 'false');
    });
    return wrap;
  }

  function chartSvg(fb) {
    var s = scaleOf(fb), w = wordsOf(fb), a = state();
    var comps = (fb.questions || []).filter(function (q) { return q.kind === 'prepost'; });
    var NS = 'http://www.w3.org/2000/svg';
    var W = 640, H = 300, L = 40, R = 10, TOP = 26, BOT = 40;
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('class', 'eb-ev-chart-svg');
    svg.setAttribute('role', 'img');
    function add(tag, attrs, text) {
      var e = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
      if (text != null) e.textContent = text;
      svg.appendChild(e);
      return e;
    }
    var plotH = H - TOP - BOT, plotW = W - L - R;
    var y = function (v) { return TOP + plotH - (v / s.max) * plotH; };
    for (var g = 0; g <= s.max; g += 2) {
      add('line', { x1: L, x2: W - R, y1: y(g), y2: y(g), class: 'eb-ev-grid' });
      add('text', { x: L - 10, y: y(g) + 5, class: 'eb-ev-axis', 'text-anchor': 'end' }, String(g));
    }
    var slot = plotW / Math.max(1, comps.length), bw = Math.min(46, slot * 0.3), desc = [];
    comps.forEach(function (q, i) {
      var cx = L + slot * i + slot / 2;
      [['before', -1], ['after', 1]].forEach(function (side) {
        var v = a[q.id + '_' + side[0]];
        var x = cx + (side[1] < 0 ? -bw - 3 : 3);
        if (isRating(v, s)) {
          add('rect', { x: x, y: y(v), width: bw, height: y(0) - y(v), rx: 5, class: 'eb-ev-bar eb-ev-bar-' + side[0] });
          add('text', { x: x + bw / 2, y: y(v) - 8, class: 'eb-ev-val', 'text-anchor': 'middle' }, String(v));
        } else {
          add('rect', { x: x, y: y(0) - 3, width: bw, height: 3, rx: 1.5, class: 'eb-ev-bar-empty' });
        }
      });
      add('text', { x: cx, y: H - 12, class: 'eb-ev-cat', 'text-anchor': 'middle' }, q.short);
      desc.push(q.short + ': ' + w.before.toLowerCase() + ' ' + (a[q.id + '_before'] || '—') + ', ' +
        w.after.toLowerCase() + ' ' + (a[q.id + '_after'] || '—'));
    });
    svg.setAttribute('aria-label', w.chart + '. ' + desc.join('; '));
    return svg;
  }

  function introBlock(fb) {
    var box = make('div', 'eb-ev-introbox');
    box.appendChild(make('h2', 'eb-ev-title', fb.formTitle));
    if (fb.formSubtitle) {
      var chips = make('ul', 'eb-ev-areas');
      fb.formSubtitle.split('|').forEach(function (x) { chips.appendChild(make('li', '', x.trim())); });
      box.appendChild(chips);
    }
    var letter = make('div', 'eb-ev-letter');
    paragraphs(fb.formDescription).forEach(function (p, i) { letter.appendChild(make('p', i === 0 ? 'eb-ev-dear' : '', p)); });
    box.appendChild(letter);
    var s = scaleOf(fb);
    var legend = make('div', 'eb-ev-scale');
    legend.appendChild(make('p', 'eb-ev-scale-h', 'Assessment scale'));
    var ul = make('ul');
    [[String(s.min), s.low], [String(s.max), s.high], [s.na, s.naText]].forEach(function (x) {
      var li = make('li');
      li.appendChild(make('b', '', x[0]));
      li.appendChild(make('span', '', x[1]));
      ul.appendChild(li);
    });
    legend.appendChild(ul);
    box.appendChild(legend);
    return box;
  }

  function whoBlock(fb) {
    var card = make('div', 'eb-ev-card eb-ev-who');
    (fb.fields || []).forEach(function (f) {
      if (f.kind === 'choice') {
        card.appendChild(make('p', 'eb-ev-q', f.title));
        var group = make('div', 'eb-ev-choices');
        group.setAttribute('role', 'radiogroup');
        group.setAttribute('aria-label', f.title);
        var btns = (f.options || []).map(function (o) {
          var b = make('button', 'eb-ev-choice', o);
          b.type = 'button';
          b.setAttribute('role', 'radio');
          b.addEventListener('click', function () { state()[f.id] = o; changed(); });
          group.appendChild(b);
          return b;
        });
        watch(group, function () {
          btns.forEach(function (b) { b.setAttribute('aria-checked', b.textContent === state()[f.id] ? 'true' : 'false'); });
        });
        card.appendChild(group);
      } else {
        card.appendChild(textField(f, 'input'));
      }
    });
    return card;
  }

  function textField(f, tag) {
    var lab = make('label', 'eb-ev-field');
    lab.appendChild(make('span', 'eb-ev-q', f.title));
    var inp = make(tag, 'eb-ev-input');
    if (tag === 'input') inp.type = 'text';
    else inp.rows = 4;
    // changed(): a required text answer (the locality) counts in "N of M answers given" as it is typed
    inp.addEventListener('input', function () { state()[f.id] = inp.value; changed(); });
    stopKeys(inp);
    watch(lab, function () { if (document.activeElement !== inp) inp.value = state()[f.id] || ''; });
    lab.appendChild(inp);
    return lab;
  }

  function sectionBlock(q) {
    var sec = make('div', 'eb-ev-section');
    sec.appendChild(make('h3', '', q.title));
    if (q.help) sec.appendChild(make('p', '', q.help));
    return sec;
  }

  function scaleBlock(fb, q) {
    var s = scaleOf(fb);
    var card = make('div', 'eb-ev-card');
    card.appendChild(make('p', 'eb-ev-q', q.title));
    card.appendChild(slider(fb, { id: q.id, title: q.title }, s.min + ' — ' + s.low + ' · ' + s.max + ' — ' + s.high));
    return card;
  }

  function prepostBlock(fb, q) {
    var w = wordsOf(fb);
    var card = make('div', 'eb-ev-card eb-ev-pp');
    var head = make('div', 'eb-ev-pp-head');
    head.appendChild(make('span', 'eb-ev-pp-k', q.short));
    var t = make('div');
    t.appendChild(make('p', 'eb-ev-pp-title', q.title.replace(/^SC\d+\.\s*/, '')));
    if (q.help) t.appendChild(make('p', 'eb-ev-pp-help', q.help));
    head.appendChild(t);
    card.appendChild(head);
    var two = make('div', 'eb-ev-pp-two');
    two.appendChild(slider(fb, { id: q.id + '_before', title: q.title + ' — ' + w.before, noNA: true }, w.before, 'is-before'));
    two.appendChild(slider(fb, { id: q.id + '_after', title: q.title + ' — ' + w.after, noNA: true }, w.after, 'is-after'));
    card.appendChild(two);
    var pr = make('div', 'eb-ev-progress');
    pr.appendChild(make('span', '', w.progress));
    var v = make('b');
    pr.appendChild(v);
    card.appendChild(pr);
    watch(pr, function () {
      var p = progress(state()[q.id + '_before'], state()[q.id + '_after']);
      v.textContent = p ? p.text : '—';
      v.className = p ? 'is-' + p.sign : '';
    });
    return card;
  }

  function chartBlock(fb) {
    var w = wordsOf(fb);
    var fig = make('figure', 'eb-ev-card eb-ev-chart');
    fig.appendChild(make('figcaption', '', w.chart));
    var holder = make('div', 'eb-ev-chart-holder');
    fig.appendChild(holder);
    var legend = make('p', 'eb-ev-legend');
    legend.appendChild(make('span', 'is-before', w.before));
    legend.appendChild(make('span', 'is-after', w.after));
    fig.appendChild(legend);
    // the numbers under the chart: before, after and the progress of each competence
    var comps = (fb.questions || []).filter(function (q) { return q.kind === 'prepost'; });
    var table = make('table', 'eb-ev-ptable');
    var hr = make('tr');
    ['', w.before, w.after, w.progress].forEach(function (h) { hr.appendChild(make('th', '', h)); });
    table.appendChild(hr);
    var cells = comps.map(function (q) {
      var tr = make('tr');
      var name = make('td');
      name.appendChild(make('b', '', q.short));
      name.appendChild(document.createTextNode(' ' + q.title.replace(/^SC\d+\.\s*/, '')));
      tr.appendChild(name);
      var c = [make('td'), make('td'), make('td')];
      c.forEach(function (x) { tr.appendChild(x); });
      table.appendChild(tr);
      return { q: q, c: c };
    });
    fig.appendChild(table);
    watch(holder, function () {
      while (holder.firstChild) holder.removeChild(holder.firstChild);
      holder.appendChild(chartSvg(fb));
      var a = state(), s = scaleOf(fb);
      cells.forEach(function (x) {
        var b = a[x.q.id + '_before'], f = a[x.q.id + '_after'], p = progress(b, f);
        x.c[0].textContent = isRating(b, s) ? String(b) : '—';
        x.c[1].textContent = isRating(f, s) ? String(f) : '—';
        x.c[2].textContent = p ? p.text : '—';
        x.c[2].className = p ? 'is-' + p.sign : '';
      });
    });
    return fig;
  }

  function sendBlock(fb) {
    var box = make('div', 'eb-ev-send');
    box.appendChild(make('p', 'eb-ev-send-h', 'Thank you for your evaluation!'));
    box.appendChild(make('p', 'eb-ev-send-p', 'Your answers are kept on this device. When everything is rated, ' +
      'press the button: the Google Form opens with your answers filled in — check them and press “Submit”.'));
    var count = make('p', 'eb-ev-count');
    box.appendChild(count);
    var total = items(fb).filter(function (it) { return it.required; }).length;
    watch(count, function () {
      var left = missing(fb, state()).length;
      count.textContent = (total - left) + ' of ' + total + ' answers given';
      count.classList.toggle('is-done', left === 0);
    });
    var row = make('div', 'eb-ev-send-row');
    var msg = make('p', 'eb-ev-msg');
    msg.setAttribute('role', 'status');
    msg.setAttribute('aria-live', 'polite');
    var send = make('button', 'eb-ev-send-btn', T.send);
    send.type = 'button';
    send.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      var miss = missing(fb, state());
      msg.className = 'eb-ev-msg';
      if (miss.length) {
        msg.textContent = T.missing + miss.join(', ') + '.';
        msg.classList.add('is-warn');
        return;
      }
      var url = prefillUrl(fb, state());
      if (!url) {
        msg.textContent = T.noUrl;
        msg.classList.add('is-warn');
        return;
      }
      root.open(url, '_blank', 'noopener');
      msg.textContent = T.sent;
      msg.classList.add('is-ok');
    });
    var clear = make('button', 'eb-ev-clear', T.clear);
    clear.type = 'button';
    clear.addEventListener('click', function () {
      var a = state();
      Object.keys(a).forEach(function (k) { delete a[k]; });
      msg.textContent = '';
      changed();
    });
    row.appendChild(send);
    row.appendChild(clear);
    box.appendChild(row);
    box.appendChild(msg);
    return box;
  }

  function block(fb, name) {
    if (name === 'intro') return introBlock(fb);
    if (name === 'who') return whoBlock(fb);
    if (name === 'chart') return chartBlock(fb);
    if (name === 'send') return sendBlock(fb);
    var q = null;
    (fb.questions || []).forEach(function (x) { if (x.id === name) q = x; });
    if (!q) return null;
    if (q.kind === 'section') return sectionBlock(q);
    if (q.kind === 'scale') return scaleBlock(fb, q);
    if (q.kind === 'prepost') return prepostBlock(fb, q);
    if (q.kind === 'paragraph') return textField(q, 'textarea');
    return null;
  }

  function blocksOf(fb, names) {
    var out = [];
    names.forEach(function (n) {
      if (n === 'all') {
        (fb.questions || []).forEach(function (q, i, qs) {
          out.push(q.id);
          if (q.kind === 'prepost' && (!qs[i + 1] || qs[i + 1].kind !== 'prepost')) out.push('chart');
        });
      } else out.push(n);
    });
    return out;
  }

  /* ---------- the book pages ---------- */

  function page(fb, names, index, total) {
    var el = make('div', 'eb-ev eb-evp');
    el.setAttribute('data-eb-nogesture', '');
    var head = make('header', 'eb-ev-runner');
    head.appendChild(make('span', 'eb-ev-runner-title', 'ENGLISH 8'));
    var sub = make('span', 'eb-ev-runner-sub', 'FINAL EVALUATION · ' + (index + 1) + ' / ' + total);
    head.appendChild(sub);
    if (index === 0) {
      var full = make('button', 'eb-ev-full', 'Open full screen');
      full.type = 'button';
      head.appendChild(full);
    }
    el.appendChild(head);
    var body = make('div', 'eb-ev-pagebody');
    blocksOf(fb, names).forEach(function (n) {
      var b = block(fb, n);
      if (b) body.appendChild(b);
    });
    el.appendChild(body);
    var foot = make('footer', 'eb-ev-foot');
    if (index + 1 < total) foot.appendChild(make('span', 'eb-ev-next', 'Continue on the next page →'));
    var B = root.BOOK || {};
    if (B.credit && B.credit.text) foot.appendChild(make('span', 'eb-ev-credit', B.credit.text));
    el.appendChild(foot);
    return el;
  }

  function renderer(fb, names, index, total) {
    return function render(container, opts) {
      var el = page(fb, names, index, total);
      if (!(opts && opts.still) && !reducedMotion()) el.classList.add('is-enter');
      container.appendChild(el);
      return el;
    };
  }

  if (typeof document === 'undefined') return;   // Node: helpers only

  /* ---------- the same questionnaire in a window (small screens: "Full screen") ---------- */

  var modal = null;   // {el, trigger, addedClass}

  function close() {
    if (!modal) return;
    var m = modal;
    modal = null;
    document.removeEventListener('keydown', onKey, true);
    if (m.el.parentNode) m.el.parentNode.removeChild(m.el);
    if (m.addedClass) document.body.classList.remove('eb-modal-open');
    changed();
    if (m.trigger && document.contains(m.trigger) && m.trigger.focus) m.trigger.focus();
  }

  function onKey(e) {
    if (modal && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }

  function open(trigger) {
    var fb = root.BOOK && root.BOOK.feedbackFinal;
    if (!fb) return false;
    close();
    var wrap = make('div', 'eb-ev-modal');
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', fb.formTitle);
    var sheet = make('div', 'eb-ev-sheet');
    var bar = make('div', 'eb-ev-bar-top');
    bar.appendChild(make('p', 'eb-ev-bar-title', fb.formTitle));
    var x = make('button', 'eb-ev-close', '×');
    x.type = 'button';
    x.setAttribute('aria-label', T.close);
    x.addEventListener('click', close);
    bar.appendChild(x);
    sheet.appendChild(bar);
    var body = make('div', 'eb-ev-body');
    blocksOf(fb, ['intro', 'who', 'all', 'send']).forEach(function (n) {
      var b = block(fb, n);
      if (b) body.appendChild(b);
    });
    sheet.appendChild(body);
    wrap.appendChild(sheet);
    wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
    var added = !document.body.classList.contains('eb-modal-open');
    if (added) document.body.classList.add('eb-modal-open');
    document.body.appendChild(wrap);
    modal = { el: wrap, trigger: trigger || null, addedClass: added };
    document.addEventListener('keydown', onKey, true);
    x.focus();
    return true;
  }

  api.open = function () { return open(null); };
  api.close = close;
  // the first page's "Full screen" button (narrow screens) — wired here, drawn by CSS
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest && e.target.closest('.eb-ev-full');
    if (b) open(b);
  });

  var B = root.BOOK;
  if (B && B.feedbackFinal) EB.extraPages = (EB.extraPages || []).concat(descriptors(B.feedbackFinal, B.pages));
})(typeof window !== 'undefined' ? window : globalThis);
