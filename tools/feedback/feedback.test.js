// Pure logic of the teacher-feedback Apps Script (tools/feedback/feedback.gs), run in a vm sandbox
// with NO Google services: every global the script would touch at load time is absent or stubbed.
// Run: node --test tools/feedback/
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const GS_PATH = path.join(__dirname, 'feedback.gs');
const SRC = fs.readFileSync(GS_PATH, 'utf8');
const CONTENT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'content', 'feedback.json'), 'utf8'));
const FINAL = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'content', 'feedback-final.json'), 'utf8'));

function load(extra) {
  const calls = [];
  const ctx = vm.createContext(Object.assign({ console: { log() {} }, calls }, extra || {}));
  new vm.Script(SRC, { filename: 'feedback.gs' }).runInContext(ctx);
  return ctx;
}
const G = load();
const plain = (x) => JSON.parse(JSON.stringify(x));

const Q = CONTENT.questions;
const F = CONTENT.fields;
const SCALES = Q.filter((q) => q.kind === 'scale');
const SECTIONS = Q.filter((q) => q.kind === 'section');
const COMMENT = Q.find((q) => q.kind === 'paragraph');
const DISTRICT = F[0].options;
const field = (id) => F.find((f) => f.id === id);
const LABELS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'N/A'];
const OPTIONS = ['1 — Very low', '2', '3', '4', '5', '6', '7', '8', '9', '10 — Very high',
  'N/A — Insufficient evidence to assess'];
const pick = (s) => (typeof s === 'number' && s >= 1 && s <= 10 ? OPTIONS[s - 1] : s === 'N/A' ? OPTIONS[10] : String(s));
// A raw response as FormApp gives it: item title -> answer (a rating is the chosen drop-down text).
function answers(district, scores, comment, teacher, locality) {
  const a = {};
  a[F[0].title] = district;
  if (locality) a[field('locality').title] = locality;
  if (teacher) a[field('teacher').title] = teacher;
  // questions the form no longer has (the student count, the old 1-5 questions) are ignored
  a['Сколько учеников работали с учебником? / Câți elevi au lucrat cu manualul?'] = '25';
  a['1. Насколько интерактивная адаптация соответствует целям Национального куррикулума'] = '5';
  scores.forEach((s, i) => { if (s != null) a[SCALES[i].title] = pick(s); });
  if (comment != null) a[COMMENT.title] = comment;
  return a;
}
const ROWS = [
  answers(DISTRICT[0], [10, 9, 8, 7, 10, 9, 8, 'N/A', 10], 'Very useful!', 'Ana', 'Congaz'),
  answers(DISTRICT[1], [8, 9, 6, 7, 10, 9, 'N/A', 'N/A', 9], ''),
  answers(DISTRICT[2], [9, 10, 7, 8, 10, 10, 9, 8, 9], null),
  answers('Other <b>4</b>', [2, 3, 3, 1, 5, 4, 4, 4, 3], 'No projector & little time')
].map((a) => G.rowFromAnswers_(a));

test('the whole file is valid JavaScript (vm.Script compiles it)', () => {
  assert.doesNotThrow(() => new vm.Script(SRC, { filename: 'feedback.gs' }));
});

test('loading touches no Google service (none exist in the sandbox)', () => {
  for (const svc of ['FormApp', 'SpreadsheetApp', 'MailApp', 'ScriptApp', 'PropertiesService',
    'Session', 'Charts', 'LockService', 'Logger', 'UrlFetchApp']) {
    assert.equal(typeof G[svc], 'undefined', svc + ' must not be defined in the test sandbox');
  }
});

test('constants: TARGET = 10 (= targetResponses), recipients include the owner address', () => {
  assert.equal(G.TARGET, 10);
  assert.equal(G.TARGET, CONTENT.targetResponses);
  assert.ok(G.NOTIFY_EMAILS.includes('elenacaranfil@orizont.md'));
});

test('FORM block equals content/feedback.json (minus site-only keys)', () => {
  const form = plain(G.FORM);
  for (const k of ['formTitle', 'formDescription', 'targetResponses', 'scale', 'fields', 'questions']) {
    assert.deepEqual(form[k], CONTENT[k], k);
  }
  assert.equal(form.formUrl, undefined);
});

test('the questionnaire: English, two sections, 5 + 4 questions rated 1-10 or N/A, no student count', () => {
  assert.match(CONTENT.formTitle, /^Teachers’ Initial Methodological Evaluation/);
  assert.match(CONTENT.formDescription, /Ministerial Order No\. 906 of 17 July 2019/);
  assert.match(CONTENT.formDescription, /1 — Very low\n10 — Very high\nN\/A — Insufficient evidence to assess$/);
  assert.deepEqual(SECTIONS.map((s) => s.title), ['SECTION 1. CURRICULUM ALIGNMENT',
    'SECTION 2. DEVELOPMENT OF CURRICULUM-SPECIFIC COMPETENCES', 'III. Learner Motivation and Engagement']);
  assert.deepEqual(plain(G.sectionOf_()), Object.fromEntries(SCALES.map((q, i) => [q.id, SECTIONS[i < 5 ? 0 : i < 9 ? 1 : 2].title])));
  assert.equal(SCALES.length, 10);
  assert.equal(SCALES[9].help, 'Please rate the educational potential of the resource on a scale from 1 to 10.');
  assert.match(SCALES[9].title, /^To what extent do you believe that the interactive digital resource has the potential to enhance students’ motivation/);
  assert.deepEqual(SCALES.slice(5, 9).map((q) => q.title.split(' — ')[0]), ['SC1', 'SC2', 'SC3', 'SC4']);
  assert.deepEqual(plain(G.scaleLabels_()), LABELS);
  assert.deepEqual(plain(G.scaleOptions_()), OPTIONS);
  assert.ok(!F.concat(Q).some((x) => /учени|elevi|students? (have )?(worked|used)/i.test(x.title)));
  assert.ok(!F.concat(Q).some((x) => /[а-яё]/i.test(x.title)), 'no Russian left in the form');
});

test('the first question asks for the district: three options, required', () => {
  assert.equal(F[0].id, 'district');
  assert.equal(F[0].kind, 'choice');
  assert.equal(G.isRequired_(F[0]), true);
  assert.deepEqual(DISTRICT, ['Comrat', 'Ceadîr-Lunga', 'Vulcănești']);
  assert.match(F[0].title, /district.*ATU Gagauzia/);
});

test('right after the district the teacher writes the locality: free text, required', () => {
  assert.deepEqual(F.map((f) => f.id), ['district', 'locality', 'teacher']);
  assert.equal(F[1].kind, 'text');
  assert.equal(G.isRequired_(F[1]), true);
  assert.match(F[1].title, /locality.*town or village/);
  assert.deepEqual(plain(FINAL.fields.map((f) => [f.id, f.kind, f.title])), plain(F.map((f) => [f.id, f.kind, f.title])));
});

test('recipients_: trims, drops blanks, removes duplicates (case-insensitive)', () => {
  assert.deepEqual(plain(G.recipients_(['', ' a@x.md ', 'A@x.md', null, 'b@y.md'])), ['a@x.md', 'b@y.md']);
  // the owner address comes from Session at run time; in the sandbox it is just absent
  assert.deepEqual(plain(G.recipients_(G.NOTIFY_EMAILS)), ['elenacaranfil@orizont.md']);
});

test('the owner address is taken from Session.getEffectiveUser() when it exists', () => {
  const S = load({ Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@gmail.com' }) } });
  assert.deepEqual(plain(S.recipients_(S.NOTIFY_EMAILS)), ['owner@gmail.com', 'elenacaranfil@orizont.md']);
});

test('isRequired_: explicit flags win; the rating questions are required by default', () => {
  assert.deepEqual(F.map((f) => G.isRequired_(f)), [true, true, false]);
  assert.ok(SCALES.every((q) => G.isRequired_(q)));
  assert.equal(G.isRequired_(COMMENT), false);
});

test('rowFromAnswers_ maps titles to ids; ratings become 1-10 or "N/A", anything else null', () => {
  const r = plain(ROWS[0]);
  assert.equal(r.district, 'Comrat');
  assert.equal(r.locality, 'Congaz');
  assert.equal(r.teacher, 'Ana');
  assert.equal(plain(ROWS[1]).locality, '', 'answers given before the question existed');
  assert.equal(r.students, undefined, 'the student count is not asked any more');
  assert.equal(r.s1, undefined, 'section headers take no answer');
  assert.deepEqual(SCALES.map((q) => r[q.id]), [10, 9, 8, 7, 10, 9, 8, 'N/A', 10, null]);
  assert.equal(r.comment, 'Very useful!');
  const odd = plain(G.rowFromAnswers_(answers('X', [11, 'abc', null, 0, '7', 'n/a', '10 — Very high', '7.5'], null)));
  assert.deepEqual(SCALES.slice(0, 8).map((q) => odd[q.id]), [null, null, null, null, 7, null, 10, null]);
  assert.deepEqual([odd.comment, odd.teacher], ['', '']);
  assert.equal(G.rowFromAnswers_({ [SCALES[0].title]: '6' })[SCALES[0].id], 6, 'a plain string answer works too');
});

test('tallyScale_ counts teachers per rating 1..10, then N/A', () => {
  assert.deepEqual(plain(G.tallyScale_(ROWS, 'c1')), [0, 1, 0, 0, 0, 0, 0, 1, 1, 1, 0]);
  assert.deepEqual(plain(G.tallyScale_(ROWS, 'sc3')), [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 2]);
  assert.deepEqual(plain(G.tallyScale_([], 'c1')), new Array(11).fill(0));
});

test('averageScore_ leaves N/A and blanks out, rounds to 2 decimals; none -> null', () => {
  assert.equal(G.averageScore_(ROWS, 'c1'), 7.25);
  assert.equal(G.averageScore_(ROWS, 'sc3'), 6);
  assert.equal(G.averageScore_(ROWS, 'sc2'), 7);
  assert.equal(G.averageScore_(ROWS.slice(0, 2), 'sc3'), null);
  assert.equal(G.averageScore_([], 'c1'), null);
});

test('scoreBg_: low ratings peach, high ones teal, N/A grey', () => {
  assert.equal(G.scoreBg_(1), '#fbd5b0');
  assert.equal(G.scoreBg_(10), '#c9e8f2');
  assert.equal(G.scoreBg_('N/A'), '#f3f3f3');
  assert.equal(G.scoreBg_(''), '#ffffff');
});

test('teacherTable_: one row per teacher, "who answered what"', () => {
  const t = plain(G.teacherTable_(ROWS));
  assert.deepEqual(t.head, ['Район / Raionul', 'Населённый пункт / Localitatea', 'Учитель / Profesorul'].concat(SCALES.map((q) => q.short)));
  assert.equal(t.body.length, 4);
  assert.deepEqual(t.body[0].slice(0, 3), ['Comrat', 'Congaz', 'Ana']);
  assert.deepEqual(t.body[1], ['Ceadîr-Lunga', '', '', 8, 9, 6, 7, 10, 9, 'N/A', 'N/A', 9, '']);
});

test('commentsOf_ keeps non-empty comments with the district', () => {
  assert.deepEqual(plain(G.commentsOf_(ROWS)), [
    { district: 'Comrat', locality: 'Congaz', teacher: 'Ana', text: 'Very useful!' },
    { district: 'Other <b>4</b>', locality: '', teacher: '', text: 'No projector & little time' }]);
});

test('computeStats_ gathers everything the report needs', () => {
  const s = plain(G.computeStats_(ROWS));
  assert.equal(s.count, 4);
  assert.deepEqual(s.scales.map((x) => x.id), SCALES.map((q) => q.id));
  assert.equal(s.scales[7].na, 2);
  assert.equal(s.scales[0].section, 'SECTION 1. CURRICULUM ALIGNMENT');
  assert.equal(s.choice, null, 'no recommendation question any more');
  assert.equal(s.comments.length, 2);
  assert.equal(s.table.body.length, 4);
});

test('planFormUpdate_: changed items get new ones, kept ones stay; old 1-5 scales go', () => {
  const wanted = F.concat(Q);
  const existing = [{ formId: 11, id: 'q1', kind: 'scale-1-5', title: 'old 1' },
    { formId: 12, id: 'district', kind: 'choice', title: 'old district' },
    { formId: 13, id: 'students', kind: 'text', title: 'students' }];
  const plan = plain(G.planFormUpdate_(wanted, existing));
  assert.equal(plan.steps.length, wanted.length);
  assert.equal(plan.steps[0].keep, 12, 'the district question is kept (new texts applied)');
  assert.ok(plan.steps.slice(1).every((x) => x.keep === null));
  assert.deepEqual(plan.remove, [11, 13]);
  // a second run changes nothing
  const now = wanted.map((it, i) => ({ formId: 50 + i, id: it.id, kind: it.kind, title: it.title }));
  const again = plain(G.planFormUpdate_(wanted, now));
  assert.deepEqual(again.steps.map((x) => x.keep), now.map((x) => x.formId));
  assert.deepEqual(again.remove, []);
});

test('planFormUpdate_: without stored ids items are recognised by title; a hand-made extra item is removed', () => {
  const wanted = F.concat(Q);
  const existing = wanted.map((it, i) => ({ formId: 70 + i, id: null, kind: it.kind, title: it.title }))
    .concat([{ formId: 99, id: null, kind: 'text', title: 'Класс(ы)' }]);
  const plan = plain(G.planFormUpdate_(wanted, existing));
  assert.deepEqual(plan.steps.map((x) => x.keep), wanted.map((it, i) => 70 + i));
  assert.deepEqual(plan.remove, [99]);
  assert.deepEqual(plain(G.planFormUpdate_(wanted, [])).steps.map((x) => x.keep), wanted.map(() => null));
});

test('shouldSendReport_ fires once per TARGET, when the count first reaches it', () => {
  assert.equal(G.shouldSendReport_(9, 10, null), false);
  assert.equal(G.shouldSendReport_(10, 10, null), true);
  assert.equal(G.shouldSendReport_(11, 10, ''), true);       // e.g. two answers arrived together
  assert.equal(G.shouldSendReport_(10, 10, G.sentFlag_(10, 10)), false);    // already sent
  assert.equal(G.shouldSendReport_(12, 10, G.sentFlag_(10, 11)), false);
  assert.equal(G.shouldSendReport_(12, 10, '10'), false);    // old plain-count flag still blocks
  // trial report at TARGET 2, trial answers deleted by hand, TARGET back to 10: the real one is sent
  assert.equal(G.sentFlag_(2, 2), '2:2');
  assert.equal(G.shouldSendReport_(9, 10, '2:2'), false);
  assert.equal(G.shouldSendReport_(10, 10, '2:2'), true);
});

test('reportSheetBlocks_: rating counts (1..10, N/A) and averages as sheet tables', () => {
  const b = plain(G.reportSheetBlocks_(G.computeStats_(ROWS)));
  assert.equal(b.ratings.length, 12);                         // header + 1..10 + N/A
  assert.deepEqual(b.ratings[0].slice(1), SCALES.map((q) => q.id));
  assert.deepEqual(b.ratings.slice(1).map((r) => r[0]), LABELS);
  assert.deepEqual(b.ratings.slice(1).map((r) => r[1]), [0, 1, 0, 0, 0, 0, 0, 1, 1, 1, 0]);
  assert.deepEqual(b.averages.slice(1).map((r) => r[1]).slice(0, 2), [7.25, 7.75]);
  assert.equal(b.averages[1][0], 'Curriculum requirements');
  assert.deepEqual(b.choice, [['Ответ / Răspuns', 'Учителей / Profesori']]);
});

test('escapeHtml_ escapes markup in teachers\' answers', () => {
  assert.equal(G.escapeHtml_('<b>"x" & \'y\'</b>'), '&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;');
  assert.equal(G.escapeHtml_(null), '');
  assert.equal(G.escapeHtml_(5), '5');
});

test('htmlBars_ draws proportional bars (fallback when a chart image fails)', () => {
  const h = G.htmlBars_([{ label: '1', value: 0 }, { label: '5', value: 4 }, { label: '4', value: 2 }], '#1f2a55');
  assert.match(h, /width:100%/);
  assert.match(h, /width:50%/);
  assert.match(h, /#1f2a55/);
});

test('reportHtml_: headings numbered in order, sections, chart images by cid, table, comments, links', () => {
  const stats = G.computeStats_(ROWS);
  const cids = Object.fromEntries(SCALES.map((q) => ['ratings_' + q.id, 'ratings_' + q.id]).concat([['averages', 'averages']]));
  const html = G.reportHtml_(stats, { images: cids, sheetUrl: 'https://docs.google.com/spreadsheets/d/S',
    formUrl: 'https://docs.google.com/forms/d/e/F/viewform', target: 10 });
  for (const cid of Object.keys(cids)) assert.ok(html.includes('src="cid:' + cid + '"'), cid);
  assert.deepEqual([...html.matchAll(/<h2[^>]*>(\d)\./g)].map((m) => m[1]), ['1', '2', '3', '4']);
  for (const s of SECTIONS) assert.ok(html.includes(G.escapeHtml_(s.title)), s.id + ' shown');
  assert.match(html, /1 = Very low · 10 = Very high/);
  assert.match(html, /N\/A: 2/);
  assert.match(html, /Район \/ Raionul/);
  assert.match(html, /Средний балл/);
  assert.match(html, /Комментарии/);
  assert.ok(html.includes('Other &lt;b&gt;4&lt;/b&gt;'), 'answers are escaped');
  assert.ok(!html.includes('Other <b>4</b>'));
  assert.ok(html.includes('No projector &amp; little time'));
  assert.ok(html.includes('https://docs.google.com/spreadsheets/d/S'));
  assert.ok(html.includes('https://docs.google.com/forms/d/e/F/viewform'));
  for (const q of SCALES) assert.ok(html.includes(G.escapeHtml_(q.title)), q.id + ' title shown');
});

test('reportHtml_ without chart images falls back to HTML bars', () => {
  const html = G.reportHtml_(G.computeStats_(ROWS), { images: {}, sheetUrl: '', formUrl: '', target: 10 });
  assert.doesNotMatch(html, /cid:/);
  assert.match(html, /width:100%/);
});

// Stubbed Google services that keep state between calls, so setup() can be run twice.
function google(opts) {
  const o = opts || {};
  const env = { log: [], props: {}, sent: [], deleted: [], forms: [], sheets: [], triggers: [
    { getHandlerFunction: () => 'onFormSubmit', id: 'old' }, { getHandlerFunction: () => 'other', id: 'keep' }],
    mailFails: o.mailFails || 0, published: o.published !== undefined ? o.published : true,
    publishWorks: o.publishWorks !== false, publishCalls: 0 };
  function item(kind) {
    const it = { kind };
    const chain = (name) => function () { it[name] = Array.from(arguments); return api; };
    const n = 1000 + env.log.length;
    const api = { setTitle: chain('title'), setRequired: chain('required'), setBounds: chain('bounds'),
      setRows: chain('rows'), setColumns: chain('columns'),
      setChoiceValues: chain('choices'), setHelpText: chain('help'),
      getId: () => n };
    env.log.push(it);
    return api;
  }
  function makeForm(id) {
    const form = { id, responses: 0,
      setDescription() { return form; }, setProgressBar() { return form; }, setCollectEmail() { return form; },
      setAllowResponseEdits() { return form; }, setLimitOneResponsePerUser() { return form; },
      setRequireLogin() { throw new Error('deprecated'); },
      supportsAdvancedResponderPermissions: () => true,
      isPublished: () => env.published,
      setPublished(v) { env.publishCalls += 1; if (env.publishWorks) env.published = v; return form; },
      setDestination(t, sid) { form.dest = [t, sid]; return form; },
      getDestinationId() { if (!form.dest) throw new Error('no destination'); return form.dest[1]; },
      addTextItem: () => item('text'), addListItem: () => item('list'),
      addSectionHeaderItem: () => item('section'),
      addMultipleChoiceItem: () => item('choice'), addParagraphTextItem: () => item('paragraph'),
      getId: () => id, getPublishedUrl: () => 'https://docs.google.com/forms/d/e/PUB' + id + '/viewform',
      getEditUrl: () => 'https://docs.google.com/forms/d/' + id + '/edit',
      getResponses: () => new Array(form.responses).fill({}),
      deleteAllResponses() { form.responses = 0; return form; } };
    return form;
  }
  function makeSheet(name, formUrl, lastRow, maxRows) {
    const sh = { name, lastRow, maxRows, ops: [], getFormUrl: () => formUrl, getLastRow: () => sh.lastRow,
      getMaxRows: () => sh.maxRows,
      insertRowsAfter(after, k) { sh.ops.push(['insert', after, k]); sh.maxRows += k; },
      deleteRows(from, k) {   // row 1 is frozen: Sheets refuses to delete all the others
        if (sh.maxRows - k < 2) throw new Error('cannot delete all non-frozen rows');
        sh.ops.push(['delete', from, k]); sh.maxRows -= k; sh.lastRow = 1; } };
    return sh;
  }
  function makeSS(id) {
    const ss = { id, getId: () => id, getUrl: () => 'https://docs.google.com/spreadsheets/d/' + id,
      tabs: [makeSheet('Sheet1', null, 0, 1000), makeSheet('Form Responses 1', 'https://f', 1, 1000)],
      getSheets: () => ss.tabs };
    return ss;
  }
  env.ctx = load({
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@gmail.com' }) },
    FormApp: {
      create: (t) => { const f = makeForm('FORM' + (env.forms.length + 1)); f.title = t; env.forms.push(f); return f; },
      DestinationType: { SPREADSHEET: 'SS' },
      openById: (id) => { const f = env.forms.find((x) => x.id === id); if (!f) throw new Error('no form'); return f; }
    },
    SpreadsheetApp: {
      create: (nm) => { const s = makeSS('SHEET' + (env.sheets.length + 1)); s.name = nm; env.sheets.push(s); return s; },
      openById: (id) => { const s = env.sheets.find((x) => x.id === id); if (!s) throw new Error('no sheet'); return s; }
    },
    ScriptApp: {
      getProjectTriggers: () => env.triggers.slice(),
      deleteTrigger: (t) => { env.deleted.push(t.id); env.triggers = env.triggers.filter((x) => x !== t); },
      newTrigger: (fn) => ({ forForm: (id) => ({ onFormSubmit: () => ({ create: () => {
        const t = { getHandlerFunction: () => fn, getTriggerSourceId: () => id, id: 'new:' + id };
        env.triggers.push(t); return t; } }) }) })
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in env.props ? env.props[k] : null),
      setProperty: (k, v) => { env.props[k] = String(v); },
      setProperties: (x) => Object.assign(env.props, x),
      deleteProperty: (k) => { delete env.props[k]; }
    }) },
    MailApp: { sendEmail: (m) => {
      if (env.mailFails > 0) { env.mailFails -= 1; throw new Error('quota'); }
      env.sent.push(m); } },
    Logger: { log() {} }
  });
  return env;
}

test('setup() builds the form exactly from FORM (stubbed services, no network)', () => {
  const env = google();
  env.ctx.setup();
  const form = env.forms[0];
  assert.equal(env.forms.length, 1);
  assert.equal(form.title, CONTENT.formTitle);
  const items = env.log;
  const all = F.concat(Q);
  assert.deepEqual(items.map((x) => x.kind), all.map((x) => (x.kind === 'scale' ? 'list' : x.kind)));
  assert.deepEqual(items.map((x) => x.title[0]), all.map((x) => x.title));
  assert.deepEqual(items.map((x) => (x.required ? x.required[0] : 'none')),
    all.map((x) => (x.kind === 'section' ? 'none' : G.isRequired_(x))));
  const list = items[all.indexOf(SCALES[0])];
  assert.deepEqual(plain(list.choices[0]), OPTIONS);
  assert.equal(list.help[0], '');
  assert.equal(items[all.indexOf(SECTIONS[1])].help[0], SECTIONS[1].help);
  assert.deepEqual(plain(items[0].choices[0]), DISTRICT);
  assert.deepEqual(form.dest, ['SS', 'SHEET1']);
  assert.deepEqual(env.deleted, ['old']);
  assert.deepEqual(env.triggers.map((t) => t.id), ['keep', 'new:FORM1']);
  assert.equal(env.props.FORM_ID, 'FORM1');
  assert.equal(env.props.SHEET_ID, 'SHEET1');
  assert.deepEqual(Object.values(JSON.parse(env.props.ITEM_MAP)), F.concat(Q).map((x) => x.id));
  assert.equal(env.props.REPORT_SENT, undefined);
  assert.equal(env.sent.length, 1);
  assert.equal(env.sent[0].to, 'owner@gmail.com,elenacaranfil@orizont.md');
  assert.ok(env.sent[0].htmlBody.includes('https://docs.google.com/forms/d/e/PUBFORM1/viewform'));
  assert.ok(env.sent[0].htmlBody.includes('https://docs.google.com/spreadsheets/d/SHEET1'));
  assert.doesNotMatch(env.sent[0].htmlBody, /не опубликована/);
  assert.equal(env.publishCalls, 0);
});

test('setup() run twice: same form, same sheet, one trigger, links mailed again', () => {
  const env = google();
  env.ctx.setup();
  env.props.REPORT_SENT = '10:10';
  env.ctx.setup();
  assert.equal(env.forms.length, 1);
  assert.equal(env.sheets.length, 1);
  assert.deepEqual(env.triggers.map((t) => t.id), ['keep', 'new:FORM1']);
  assert.equal(env.props.REPORT_SENT, '10:10');
  assert.equal(env.sent.length, 2);
  assert.equal(env.sent[1].htmlBody, env.sent[0].htmlBody);
});

test('setup() failing at the e-mail is re-run without creating a second form or sheet', () => {
  const env = google({ mailFails: 1 });
  assert.throws(() => env.ctx.setup(), /quota/);
  assert.equal(env.props.FORM_ID, 'FORM1');
  env.ctx.setup();
  assert.equal(env.forms.length, 1);
  assert.equal(env.sheets.length, 1);
  assert.equal(env.sent.length, 1);
});

test('setup() finds the sheet through the form when SHEET_ID was lost', () => {
  const env = google();
  env.ctx.setup();
  delete env.props.SHEET_ID;
  env.ctx.setup();
  assert.equal(env.sheets.length, 1);
  assert.equal(env.props.SHEET_ID, 'SHEET1');
  delete env.forms[0].dest;                    // response destination unlinked in the Forms UI
  env.ctx.setup();
  assert.equal(env.sheets.length, 1);
  assert.deepEqual(env.forms[0].dest, ['SS', 'SHEET1']);
});

test('setup() publishes an unpublished form; warns in the e-mail if it stays unpublished', () => {
  const env = google({ published: false });
  env.ctx.setup();
  assert.equal(env.publishCalls, 1);
  assert.equal(env.published, true);
  assert.doesNotMatch(env.sent[0].htmlBody, /не опубликована/);
  const stuck = google({ published: false, publishWorks: false });
  stuck.ctx.setup();
  assert.match(stuck.sent[0].htmlBody, /не опубликована/);
});

test('clearTrialResponses: deletes trial answers and sheet rows, keeps the sheet valid', () => {
  const env = google();
  env.ctx.setup();
  env.forms[0].responses = 2;
  const tab = env.sheets[0].tabs[1];
  tab.lastRow = 3; tab.maxRows = 3;           // header + 2 answers fill the sheet exactly
  env.props.REPORT_SENT = '2:2';
  env.ctx.clearTrialResponses();
  assert.equal(env.forms[0].responses, 0);
  assert.deepEqual(tab.ops, [['insert', 3, 1], ['delete', 2, 2]]);
  assert.deepEqual(env.sheets[0].tabs[0].ops, []);
  assert.equal(env.props.REPORT_SENT, undefined);
});

test('clearTrialResponses refuses when there are more than MAX_TRIAL_RESPONSES answers', () => {
  const env = google();
  env.ctx.setup();
  env.forms[0].responses = env.ctx.MAX_TRIAL_RESPONSES + 1;
  env.props.REPORT_SENT = '10:10';
  assert.throws(() => env.ctx.clearTrialResponses(), /ничего не удалено/);
  assert.equal(env.forms[0].responses, env.ctx.MAX_TRIAL_RESPONSES + 1);
  assert.equal(env.props.REPORT_SENT, '10:10');
});

/* ---------------- the final questionnaire (end of the book) ---------------- */

test('FORM_FINAL equals content/feedback-final.json (minus site-only keys); FORM stays the first one', () => {
  const f = plain(G.FORM_FINAL);
  for (const k of ['formTitle', 'formSubtitle', 'formDescription', 'scale', 'prepost', 'fields', 'questions']) {
    assert.deepEqual(f[k], FINAL[k], k);
  }
  assert.equal(f.formUrl, undefined);
  assert.equal(f.entries, undefined);
  assert.equal(G.FORM.formTitle, CONTENT.formTitle);
});

test('withForm_ switches the form for the call only, even when it throws', () => {
  assert.equal(G.withForm_('final', () => G.FORM.formTitle), FINAL.formTitle);
  assert.equal(G.FORM.formTitle, CONTENT.formTitle);
  assert.throws(() => G.withForm_('final', () => { throw new Error('x'); }), /x/);
  assert.equal(G.FORM.formTitle, CONTENT.formTitle);
  assert.equal(G.CTX.prefix, '');
});

test('final form items: each competence gives a before and an after rating 1-10 (no N/A)', () => {
  G.withForm_('final', () => {
    const items = plain(G.allItems_());
    const sc1 = items.filter((x) => x.prepost === 'sc1');
    assert.deepEqual(sc1.map((x) => [x.id, x.title, x.noNA, x.help]), [
      ['sc1_before', 'SC1. Linguistic Competence — Before implementation', true, 'Vocabulary, grammar and linguistic accuracy'],
      ['sc1_after', 'SC1. Linguistic Competence — After implementation', true, 'Vocabulary, grammar and linguistic accuracy']]);
    assert.deepEqual(plain(G.scaleOptions_(false)), OPTIONS.slice(0, 10));
    assert.equal(G.formDescription_(), FINAL.formSubtitle + '\n\n' + FINAL.formDescription);
  });
});

function finalRows() {
  return G.withForm_('final', () => {
    const items = G.allItems_();
    const one = (b, a, other) => {
      const ans = { [FINAL.fields[0].title]: 'Comrat' };
      items.forEach((x) => {
        if (x.kind !== 'scale') return;
        ans[x.title] = x.id.endsWith('_before') ? pick(b) : x.id.endsWith('_after') ? pick(a) : pick(other);
      });
      return G.rowFromAnswers_(ans);
    };
    return [one(5, 7, 8), one(4, 8, 'N/A')];
  });
}

test('final report: averages before and after per competence, progress, chart table, teacher table', () => {
  G.withForm_('final', () => {
    const st = plain(G.computeStats_(finalRows()));
    assert.deepEqual(st.prepost.map((q) => [q.short, q.before, q.after, q.progress]),
      [['SC1', 4.5, 7.5, 3], ['SC2', 4.5, 7.5, 3], ['SC3', 4.5, 7.5, 3], ['SC4', 4.5, 7.5, 3]]);
    assert.equal(st.scales.length, 9);
    assert.equal(st.scales[0].avg, 8);
    assert.equal(st.scales[0].na, 1);
    assert.deepEqual(st.table.body[1].slice(-4), ['4 → 8', '4 → 8', '4 → 8', '4 → 8']);
    const b = plain(G.reportSheetBlocks_(st));
    assert.deepEqual(b.prepost, [['', 'Before implementation', 'After implementation'],
      ['SC1', 4.5, 7.5], ['SC2', 4.5, 7.5], ['SC3', 4.5, 7.5], ['SC4', 4.5, 7.5]]);
    const html = G.reportHtml_(st, { images: { prepost: 'prepost' } });
    assert.match(html, /Comparative Competence Development/);
    assert.ok(html.includes('src="cid:prepost"'));
    assert.match(html, /\+3</);
    assert.match(html, /SC4\. Pluricultural and Intercultural Competence/);
  });
});

test('the first questionnaire has no before/after part in its report', () => {
  const st = plain(G.computeStats_(ROWS));
  assert.deepEqual(st.prepost, []);
  assert.doesNotMatch(G.reportHtml_(G.computeStats_(ROWS), { images: {} }), /Comparative Competence/);
});

test('setupFinal(): its own form, FINAL_ properties, both triggers kept, links only logged (no e-mail)', () => {
  const env = google();
  env.ctx.setup();
  const mails = env.sent.length;
  env.ctx.setupFinal();
  assert.equal(env.forms.length, 2);
  assert.equal(env.forms[1].title, FINAL.formTitle);
  assert.equal(env.props.FORM_ID, 'FORM1');
  assert.equal(env.props.FINAL_FORM_ID, 'FORM2');
  assert.equal(env.props.FINAL_SHEET_ID, 'SHEET2');
  assert.deepEqual(env.triggers.map((t) => t.id), ['keep', 'new:FORM1', 'new:FORM2']);
  assert.equal(env.sent.length, mails, 'no e-mail from setupFinal');
  const kinds = env.log.slice(-G.withForm_('final', () => G.allItems_().length)).map((x) => x.kind);
  assert.equal(kinds.filter((k) => k === 'list').length, 9 + 8);
  env.ctx.setupFinal();                         // re-run: nothing new
  assert.equal(env.forms.length, 2);
  assert.deepEqual(env.triggers.map((t) => t.id), ['keep', 'new:FORM1', 'new:FORM2']);
  env.ctx.setup();                              // and the first one keeps the final trigger
  assert.deepEqual(env.triggers.map((t) => t.id), ['keep', 'new:FORM2', 'new:FORM1']);
});

test('formKeyOf_: an answer from the final form is reported with the final questionnaire', () => {
  const env = google();
  env.ctx.setup();
  env.ctx.setupFinal();
  assert.equal(env.ctx.formKeyOf_({ source: { getId: () => 'FORM2' } }), 'final');
  assert.equal(env.ctx.formKeyOf_({ source: { getId: () => 'FORM1' } }), 'initial');
  assert.equal(env.ctx.formKeyOf_(undefined), 'initial');
});
