'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const tp = require('../js/reader/titlepage.js');
const model = require('../js/reader/pages.js');

const CONTENT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'content', 'titlepage.json'), 'utf8'));
const PAGES = [0, 1, 2, 3].map((n) => ({ n, img: 'pages/p00' + n + '.jpg', w: 1575, h: 2048 }));

test('parseBadge splits the cover-style badge; anything else -> null', () => {
  assert.deepEqual(tp.parseBadge('Level A 2.4 | Form 8'), { level: 'Level', letter: 'A', num: '2.4', form: 'Form 8' });
  assert.equal(tp.parseBadge('Form 8'), null);
  assert.equal(tp.parseBadge(''), null);
});

test('splitTitle separates a trailing number ("ENGLISH 8")', () => {
  assert.deepEqual(tp.splitTitle('ENGLISH 8'), { word: 'ENGLISH', num: '8' });
  assert.deepEqual(tp.splitTitle('ENGLISH'), { word: 'ENGLISH', num: '' });
});

test('splitName separates the courtesy title ("Mrs ELENA CARANFIL")', () => {
  assert.deepEqual(tp.splitName('Mrs ELENA CARANFIL'), { pre: 'Mrs', name: 'ELENA CARANFIL' });
  assert.deepEqual(tp.splitName('ELENA CARANFIL'), { pre: '', name: 'ELENA CARANFIL' });
});

test('descriptors: two title pages after the cover, sized like the printed pages', () => {
  const d = tp.descriptors(CONTENT, PAGES);
  assert.deepEqual(d.map((x) => [x.id, x.after, x.w, x.h, x.label]), [
    ['title-a', 0, 1575, 2048, 'Title page'],
    ['title-b', 'title-a', 1575, 2048, 'Title page']
  ]);
  assert.equal(typeof d[0].render, 'function');
  assert.deepEqual(tp.descriptors(null, PAGES), []);
});

test('sectionsFor puts the brief description on page A and the rest on page B', () => {
  assert.deepEqual(tp.sectionsFor(CONTENT, 'a').map((s) => s.id), ['description']);
  assert.deepEqual(tp.sectionsFor(CONTENT, 'b').map((s) => s.id), ['problem', 'copyright']);
});

test('with the reader model: cover, [title-a | title-b], p1 alone, then 2|3', () => {
  const m = model.create(PAGES, tp.descriptors(CONTENT, PAGES));
  assert.deepEqual(m.order, [0, 'title-a', 'title-b', 1, 2, 3]);
  assert.deepEqual(m.viewFor('title-a', true), ['title-a', 'title-b']);
  assert.deepEqual(m.viewFor(1, true), [1]);
  assert.equal(m.after([0]), 'title-a');
  assert.equal(m.before([1]), 'title-b');
  assert.equal(m.label(['title-a', 'title-b']), 'Title page');
});

/* ---------------- "Leave feedback" button on page B (BOOK.feedback) ---------------- */

const FB = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'content', 'feedback.json'), 'utf8'));

// A tiny DOM: just what titlepage.js uses (no jsdom in this project).
class FakeEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attrs = {};
    this.listeners = {};
    this.style = {};
    this._text = '';
    this.className = '';
    const self = this;
    this.classList = {
      add(...c) { const s = new Set(self.className.split(/\s+/).filter(Boolean)); c.forEach((x) => s.add(x)); self.className = [...s].join(' '); },
      remove(...c) { self.className = self.className.split(/\s+/).filter((x) => x && !c.includes(x)).join(' '); },
      contains(c) { return self.className.split(/\s+/).includes(c); }
    };
  }
  set textContent(v) { this.children = []; this._text = String(v); }
  get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(c) { this.children.push(c); c.parentNode = this; return c; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); return c; }
  addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
  click() { (this.listeners.click || []).forEach((fn) => fn({ type: 'click', preventDefault() {}, stopPropagation() {} })); }
  focus() {}
}
function fakeDocument() {
  const body = new FakeEl('body');
  return {
    body,
    createElement: (t) => new FakeEl(t),
    createElementNS: (ns, t) => new FakeEl(t),
    getElementById: () => null
  };
}
function all(el, pred, out = []) {
  if (pred(el)) out.push(el);
  el.children.forEach((c) => all(c, pred, out));
  return out;
}
const byClass = (el, c) => all(el, (x) => x.classList && x.classList.contains(c));

function renderB(fb) {
  const doc = fakeDocument();
  global.document = doc;
  const box = new FakeEl('div');
  const d = tp.descriptors(CONTENT, PAGES, fb);
  d[1].render(box, { still: true });
  return { doc, box, root: box.children[0] };
}

test('splitBilingual splits "Русский / Română" at the first " / "', () => {
  assert.deepEqual(tp.splitBilingual('Оставить отзыв / Lăsați un feedback'), ['Оставить отзыв', 'Lăsați un feedback']);
  assert.deepEqual(tp.splitBilingual('Feedback'), ['Feedback']);
});

test('feedbackAction: an https link opens; empty or non-https -> a toast', () => {
  const url = 'https://docs.google.com/forms/d/e/X/viewform';
  assert.deepEqual(tp.feedbackAction({ buttonLabel: 'x', formUrl: url }), { kind: 'open', url });
  const toast = { kind: 'toast', text: 'The questionnaire link is not set up yet' };
  assert.deepEqual(tp.feedbackAction({ buttonLabel: 'x', formUrl: '' }), toast);
  assert.deepEqual(tp.feedbackAction({ buttonLabel: 'x', formUrl: 'javascript:alert(1)' }), toast);
  assert.deepEqual(tp.feedbackAction(null), toast);
  assert.equal(tp.FEEDBACK_HINT, 'Please evaluate the resource before using it in class · about 5 minutes');
  assert.equal(tp.FEEDBACK_KICKER, 'For teachers');
});

test('page B opens with the questionnaire banner right under the running head; label from BOOK.feedback', () => {
  const { root } = renderB({ buttonLabel: FB.buttonLabel, formUrl: '' });
  const kids = root.children.map((c) => c.className.split(' ')[0] + (c.className.includes('copyright') ? ':copyright' : ''));
  assert.deepEqual(kids.slice(0, 2), ['eb-tp-runner', 'eb-tp-fb']);
  assert.equal(kids[kids.length - 1], 'eb-tp-sec:copyright');
  const [btn] = byClass(root, 'eb-tp-fb-btn');
  assert.ok(btn, 'button present');
  assert.equal(btn.tagName, 'BUTTON');
  assert.equal(btn.getAttribute('type'), 'button');
  assert.equal(btn.getAttribute('aria-label'), FB.buttonLabel);
  assert.equal(byClass(btn, 'eb-tp-fb-ru')[0].textContent, 'Teachers’ Evaluation Questionnaire');
  assert.equal(byClass(btn, 'eb-tp-fb-ro').length, 0, 'English only: one line');
  assert.equal(byClass(btn, 'eb-tp-fb-kicker')[0].textContent, 'For teachers');
  assert.equal(byClass(btn, 'eb-tp-fb-hint')[0].textContent, tp.FEEDBACK_HINT, 'the hint is part of the button');
  assert.equal(byClass(btn, 'eb-tp-fb-go')[0].textContent, 'Open');
});

test('no BOOK.feedback -> page B has no button', () => {
  const { root } = renderB(undefined);
  assert.equal(byClass(root, 'eb-tp-fb-btn').length, 0);
});

test('click with a form link -> window.open(url, "_blank", "noopener")', () => {
  const url = 'https://docs.google.com/forms/d/e/X/viewform';
  const { root, doc } = renderB({ buttonLabel: FB.buttonLabel, formUrl: url });
  const calls = [];
  global.open = (...a) => { calls.push(a); return null; };
  try {
    byClass(root, 'eb-tp-fb-btn')[0].click();
  } finally {
    delete global.open;
  }
  assert.deepEqual(calls, [[url, '_blank', 'noopener']]);
  assert.equal(byClass(doc.body, 'eb-toast').length, 0);
});

test('click with an empty formUrl -> a toast, nothing opened', () => {
  const { root, doc } = renderB({ buttonLabel: FB.buttonLabel, formUrl: '' });
  const calls = [];
  global.open = (...a) => { calls.push(a); };
  try {
    byClass(root, 'eb-tp-fb-btn')[0].click();
  } finally {
    delete global.open;
  }
  assert.deepEqual(calls, []);
  const [t] = byClass(doc.body, 'eb-toast');
  assert.ok(t, 'toast shown');
  assert.equal(t.textContent, 'The questionnaire link is not set up yet');
  assert.equal(t.getAttribute('role'), 'status');
  assert.ok(t.classList.contains('is-on'));
  tp._hideToastNow();
});
