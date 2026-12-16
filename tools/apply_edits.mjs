// Puts the edited texts of content/ into the book (site/data/book.js), without the textbook PDF.
//
//     node tools/apply_edits.mjs            check everything and update the book
//     node tools/apply_edits.mjs --check    check only, change nothing
//
// The hosting runs this after every change in the repository (vercel.json). Places on the pages
// (icons, coloured words) come from content/positions.json. When something is wrong, nothing is
// written, the list of problems is printed and the exit code is 1, so the published book stays
// as it was.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TYPES = ['single', 'typein', 'dragfill', 'correct', 'open', 'match', 'choice', 'multi', 'order', 'sort'];
const ITEM_TYPES = ['single', 'typein', 'correct', 'choice', 'multi', 'order', 'open'];
const ICONS = ['activity', 'answers', 'audio'];
const HOTSPOT_FIELDS = ['activity', 'audio', 'label', 'size', 'pointer', 'choices'];
const FINAL_KEYS = ['formTitle', 'formSubtitle', 'formDescription', 'buttonLabel', 'formUrl', 'entries', 'scale',
  'prepost', 'fields', 'questions', 'pages'];
const TEXT_KEYS = ['instruction', 'prompt', 'q', 'sample', 'explain', 'text', 'title', 'label', 'wrong', 'span', 'ipa', 'ru', 'en'];

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.trim() !== '';
const isTextList = (v) => Array.isArray(v) && v.length > 0 && v.every(isText);
const isIndex = (k, n) => Number.isInteger(k) && k >= 0 && k < n;
const isPerm = (v, n) => Array.isArray(v) && v.length === n && v.every((k) => isIndex(k, n)) && new Set(v).size === n;
const list = (v) => (Array.isArray(v) ? v : []);

// ---------------------------------------------------------------- reading JSON with a clear error

/** Strict JSON reader used only to find where a file is broken: { at, why } or null. */
export function jsonProblem(src) {
  let i = 0;
  const fail = (why, at = i) => { throw { at, why }; };
  const ws = () => { while (i < src.length && ' \t\r\n'.includes(src[i])) i++; };
  const str = () => {
    const start = i++;
    for (;;) {
      if (i >= src.length || src[i] === '\n') fail('текст не закрыт кавычкой "', start);
      const c = src[i++];
      if (c === '"') return;
      if (c < ' ') fail('внутри текста есть недопустимый символ (например, табуляция)', i - 1);
      if (c === '\\') {
        const m = /^(?:["\\/bfnrt]|u[0-9a-fA-F]{4})/.exec(src.slice(i, i + 5));
        if (!m) fail('после знака \\ может стоять только " \\ / n', i - 1);
        i += m[0].length;
      }
    }
  };
  const next = (close) => {
    ws();
    if (src[i] === ',') {
      const comma = i++;
      ws();
      if (src[i] === close) fail(`лишняя запятая перед ${close}`, comma);
      return true;
    }
    if (src[i] === close) { i++; return false; }
    return fail(`здесь не хватает запятой или ${close}. Если кавычки " стоят внутри текста, замените их на “ ”`);
  };
  const value = () => {
    ws();
    const c = src[i];
    if (c === '"') return str();
    if (c === '{') {
      i++; ws();
      if (src[i] === '}') { i++; return; }
      do {
        ws();
        if (src[i] !== '"') fail('здесь должно быть название поля в кавычках "');
        str(); ws();
        if (src[i] !== ':') fail('после названия поля нужно двоеточие');
        i++; value();
      } while (next('}'));
      return;
    }
    if (c === '[') {
      i++; ws();
      if (src[i] === ']') { i++; return; }
      do value(); while (next(']'));
      return;
    }
    const m = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(src.slice(i, i + 40));
    if (!m) fail('здесь должен быть текст в кавычках ", число или список');
    i += m[0].length;
  };
  try {
    value(); ws();
    if (i < src.length) fail('после конца файла осталось что-то лишнее');
    return null;
  } catch (e) {
    if (e && e.why) return e;
    throw e;
  }
}

function readJson(root, rel, problems) {
  const src = readFileSync(join(root, rel), 'utf8').replace(/^﻿/, '');
  try { return JSON.parse(src); } catch (e) {
    const p = jsonProblem(src) || { at: 0, why: e.message };
    const before = src.slice(0, p.at).split('\n');
    problems.push(`${rel}, строка ${before.length}: ${p.why}`);
    return null;
  }
}

// ---------------------------------------------------------------- the version of an exercise

const REV_SKIP = ['explain', 'review', 'sample'];

/** JSON text with sorted keys and ", " / ": " between the parts. */
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(', ')}]`;
  if (isObj(v)) {
    const keys = Object.keys(v).filter((k) => !REV_SKIP.includes(k)).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}: ${canonical(v[k])}`).join(', ')}}`;
  }
  return JSON.stringify(v);
}

/** Saved answers of a learner are dropped when this changes: the exercise is not the same any
    more. Explanations and samples do not count. */
export function activityRev(activity) {
  return createHash('sha1').update(canonical(activity), 'utf8').digest('hex').slice(0, 10);
}

// ---------------------------------------------------------------- checks

const norm = (s) => String(s ?? '').toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"')
  .split(/\s+/).filter(Boolean).join(' ').replace(/[.?!,;:]+$/, '').trim();
const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

/** Words of a sentence with their places, as in site/js/activities/types/correct.js. */
function tokens(text) {
  const s = String(text);
  const out = [];
  for (const m of s.matchAll(WORD)) {
    const start = m.index;
    let e = start + m[0].length;
    const after = s[e + 1];
    if (/[sS]$/.test(m[0]) && (s[e] === '’' || s[e] === "'") && !(after && /[\p{L}\p{N}]/u.test(after))
        && !(start > 0 && (s[start - 1] === '‘' || s[start - 1] === "'"))) e++;
    out.push([s.slice(start, e), start, e]);
  }
  return out;
}

function occurrences(text, wrong) {
  const toks = tokens(text);
  const want = tokens(wrong).map((t) => norm(t[0]));
  const out = [];
  if (!want.length) return out;
  for (let k = 0; k + want.length <= toks.length; k++) {
    if (want.every((w, j) => norm(toks[k + j][0]) === w)) out.push([toks[k][1], toks[k + want.length - 1][2]]);
  }
  return out;
}

function errorSpans(item) {
  const seen = {};
  return list(item.errors).map((err) => {
    const key = norm(err.wrong);
    seen[key] = (seen[key] || 0) + 1;
    const nth = Number.isInteger(err.nth) && err.nth >= 1 ? err.nth : seen[key];
    return occurrences(item.text || '', err.wrong || '')[nth - 1] || null;
  });
}

function optionProblems(where, opts) {
  if (!(Array.isArray(opts) && opts.length >= 2)) return [`${where}: нужно не меньше двух вариантов (options)`];
  if (!opts.every(isText)) return [`${where}: среди вариантов (options) есть пустой`];
  if (new Set(opts.map(norm)).size !== opts.length) return [`${where}: один и тот же вариант записан дважды`];
  return [];
}

const badAnswer = (where, n) => `${where}: answer — это номер правильного варианта, счёт с нуля (от 0 до ${Math.max(n - 1, 0)})`;

const CHECKS = {
  single(where, it) {
    const n = list(it.options).length;
    return [...optionProblems(where, it.options), ...(isIndex(it.answer, n) ? [] : [badAnswer(where, n)])];
  },
  typein(where, it) {
    const gaps = String(it.prompt ?? '').split('{{}}').length - 1;
    if ('accepts' in it) {
      const out = 'accept' in it ? [`${where}: оставьте что-то одно — accept или accepts`] : [];
      if (!Array.isArray(it.accepts) || !it.accepts.length || !it.accepts.every(isTextList)) out.push(`${where}: accepts — это список списков правильных ответов, пустых быть не должно`);
      else if (it.accepts.length !== gaps) out.push(`${where}: пропусков {{}} — ${gaps}, а списков ответов — ${it.accepts.length}`);
      return out;
    }
    return [...(gaps === 1 ? [] : [`${where}: в prompt должен быть ровно один пропуск {{}}`]),
      ...(isTextList(it.accept) ? [] : [`${where}: нет правильного ответа (accept)`])];
  },
  choice(where, it) {
    const out = [];
    const gaps = list(it.gaps);
    const text = String(it.text ?? '');
    for (const m of text.matchAll(/\{\{([^}]*)\}\}/g)) if (!/^\d+$/.test(m[1])) out.push(`${where}: в тексте стоит {{${m[1]}}}, а нужен номер пропуска, например {{0}}`);
    const used = [...text.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
    if (!gaps.length) out.push(`${where}: нет пропусков (gaps)`);
    if (used.some((n) => n >= gaps.length) || new Set(used).size !== used.length || gaps.some((g, k) => !used.includes(k))) out.push(`${where}: каждый пропуск должен стоять в тексте один раз: {{0}}, {{1}} и так далее`);
    gaps.forEach((gap, k) => {
      const here = `${where}, пропуск ${k}`;
      const opts = isObj(gap) ? gap.options : null;
      out.push(...optionProblems(here, opts));
      const n = list(opts).length;
      if (n < 2) return;
      if (!isIndex(gap.answer, n)) out.push(badAnswer(here, n));
      if ('accept' in gap && !(Array.isArray(gap.accept) && gap.accept.length && gap.accept.every((a) => isIndex(a, n))
          && new Set(gap.accept).size === gap.accept.length && gap.accept.includes(gap.answer))) out.push(`${here}: accept — это номера подходящих вариантов, среди них должен быть answer`);
    });
    return out;
  },
  multi(where, it) {
    const out = optionProblems(where, it.options);
    const n = list(it.options).length;
    const ok = Array.isArray(it.answers) && it.answers.length && it.answers.every((k) => isIndex(k, n)) && new Set(it.answers).size === it.answers.length;
    return ok ? out : [...out, `${where}: answers — это номера правильных вариантов, счёт с нуля, без повторов`];
  },
  order(where, it) {
    if (!(Array.isArray(it.pieces) && it.pieces.length >= 2)) return [`${where}: нужно не меньше двух частей (pieces)`];
    const n = it.pieces.length;
    const out = isPerm(it.answer, n) ? [] : [`${where}: answer должен содержать номера всех ${n} частей по одному разу, счёт с нуля`];
    const acc = 'accept' in it ? it.accept : [];
    if (!Array.isArray(acc) || !acc.every((o) => isPerm(o, n))) out.push(`${where}: каждый порядок в accept должен содержать номера всех частей по одному разу`);
    if ('join' in it && typeof it.join !== 'string') out.push(`${where}: join должен быть текстом`);
    if ([it.answer, ...list(acc)].some((o) => Array.isArray(o) && o.length === n && o.every((k, i) => k === i))) out.push(`${where}: части уже стоят в правильном порядке, их нужно перемешать`);
    return out;
  },
  correct(where, it) {
    const out = [];
    const spans = errorSpans(it);
    list(it.errors).forEach((err, k) => {
      const w = `${where}, ошибка «${err.wrong}»`;
      if ('nth' in err && !(Number.isInteger(err.nth) && err.nth >= 1)) out.push(`${w}: nth — это номер повтора: 1, 2, 3…`);
      if (!spans[k]) out.push(`${w}: этих слов нет в предложении (text)`);
      if (!isTextList(err.accept)) out.push(`${w}: нет исправления (accept)`);
      if (!('alts' in err)) return;
      if (!Array.isArray(err.alts) || !err.alts.length) { out.push(`${w}: alts не должен быть пустым`); return; }
      const others = spans.filter((s, j) => j !== k && s);
      for (const alt of err.alts) {
        if (!isObj(alt) || typeof alt.span !== 'string') { out.push(`${w}: в alts нет span`); continue; }
        if (!isTextList(alt.accept)) out.push(`${w}: в alts «${alt.span}» нет исправления (accept)`);
        const sp = spans[k];
        if (!occurrences(it.text || '', alt.span).some((o) => sp && o[0] <= sp[0] && o[1] >= sp[1] && !others.some(([a, b]) => o[0] < b && a < o[1]))) out.push(`${w}: фраза «${alt.span}» в alts должна быть в предложении и содержать только эту ошибку`);
      }
    });
    return out;
  },
  open: () => [],
};

function dragfillProblems(aid, a) {
  const out = [];
  const gaps = [...String(a.text ?? '').matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1])).sort((x, y) => x - y);
  if (!(isTextList(a.answers) && isTextList(a.bank))) out.push(`${aid}: bank и answers — это списки слов, пустых быть не должно`);
  const ans = list(a.answers).filter((x) => typeof x === 'string');
  const bank = list(a.bank).filter((x) => typeof x === 'string');
  const same = (x, y) => JSON.stringify(x.map(norm).sort()) === JSON.stringify(y.map(norm).sort());
  if (gaps.length !== ans.length || gaps.some((g, i) => g !== i)) out.push(`${aid}: пропусков в тексте — ${gaps.length}, ответов — ${ans.length}; пропуски идут по порядку {{0}}, {{1}}…`);
  if (!same(ans, bank)) out.push(`${aid}: в answers должны быть те же слова, что в bank, каждое один раз`);
  if ('acceptSets' in a) {
    const sets = a.acceptSets;
    if (!Array.isArray(sets) || !sets.length || !sets.every((s) => isTextList(s) && s.length === ans.length && same(s, bank)
        && JSON.stringify(s.map(norm)) !== JSON.stringify(ans.map(norm)))) out.push(`${aid}: каждый набор в acceptSets должен состоять из слов bank и отличаться от answers`);
  }
  return out;
}

function matchProblems(aid, a) {
  if (!list(a.left).length || !list(a.right).length) return [`${aid}: left и right не должны быть пустыми`];
  if (!Array.isArray(a.answers) || a.answers.length !== a.left.length) return [`${aid}: ответов (answers) должно быть столько же, сколько слов слева: ${a.left.length}`];
  const out = [];
  if (!a.answers.every((k) => isIndex(k, a.right.length))) out.push(`${aid}: answers — это номера строк справа, счёт с нуля (от 0 до ${a.right.length - 1})`);
  if (new Set(a.answers).size !== a.answers.length) out.push(`${aid}: одна и та же строка справа указана в ответах дважды`);
  return out;
}

function sortProblems(aid, a) {
  if (list(a.columns).length < 2) return [`${aid}: нужно не меньше двух столбцов (columns)`];
  if (!list(a.words).length) return [`${aid}: нет слов (words)`];
  if (!Array.isArray(a.answers) || a.answers.length !== a.words.length) return [`${aid}: ответов (answers) должно быть столько же, сколько слов: ${a.words.length}`];
  const out = [];
  if (!a.answers.every((k) => isIndex(k, a.columns.length))) out.push(`${aid}: answers — это номера столбцов, счёт с нуля`);
  a.columns.forEach((name, c) => { if (!a.answers.includes(c)) out.push(`${aid}: в столбец «${name}» не попало ни одного слова`); });
  return out;
}

/** Known text fields must hold text ("explain": 5 or a list would break the page). */
function textProblems(aid, v, out = []) {
  if (Array.isArray(v)) v.forEach((x) => textProblems(aid, x, out));
  else if (isObj(v)) {
    for (const [k, x] of Object.entries(v)) {
      if (TEXT_KEYS.includes(k) && typeof x !== 'string') out.push(`${aid}: в поле ${k} должен быть текст в кавычках`);
      else textProblems(aid, x, out);
    }
  }
  return out;
}

/** Everything wrong with one lesson, in words the teacher can act on (empty list = fine). */
export function lessonProblems(lesson, audioIds) {
  const out = [];
  const acts = new Map();
  const shown = new Map();
  for (const a of list(lesson.activities)) {
    const aid = `задание ${a && a.id}`;
    if (!isObj(a) || !isText(a.id)) { out.push('есть задание без id'); continue; }
    if (acts.has(a.id)) out.push(`${aid}: такой id уже есть в этом уроке`);
    acts.set(a.id, a);
    if (!isText(a.instruction)) out.push(`${aid}: пустая формулировка (instruction)`);
    if (!TYPES.includes(a.type)) { out.push(`${aid}: неизвестный вид задания (type) «${a.type}»`); continue; }
    const items = list(a.items);
    if (ITEM_TYPES.includes(a.type) && !items.length) out.push(`${aid}: нет ни одного пункта (items)`);
    if (a.textRef != null && !(isObj(lesson.texts) && a.textRef in lesson.texts)) out.push(`${aid}: текста «${a.textRef}» нет в этом уроке`);
    if ('exLabel' in a && !isText(a.exLabel)) out.push(`${aid}: exLabel не должен быть пустым`);
    const label = a.exLabel ? String(a.exLabel) : a.ex == null ? '' : String(a.ex);
    if (label && shown.has(label)) out.push(`${aid}: номер ${label} уже занят заданием ${shown.get(label)}`);
    else if (label) shown.set(label, a.id);
    if ('interactive' in a && typeof a.interactive !== 'boolean') out.push(`${aid}: interactive может быть только true или false`);
    if (a.numbering != null && !['letters', 'numbers'].includes(a.numbering)) out.push(`${aid}: numbering может быть только "letters" или "numbers"`);
    textProblems(aid, a, out);
    if (CHECKS[a.type]) {
      items.forEach((it, i) => {
        const where = `${aid}, пункт ${i + 1}`;
        if (!isObj(it)) out.push(`${where}: запись повреждена`);
        else out.push(...CHECKS[a.type](where, it));
      });
    }
    if (a.type === 'dragfill') out.push(...dragfillProblems(aid, a));
    if (a.type === 'match') out.push(...matchProblems(aid, a));
    if (a.type === 'sort') out.push(...sortProblems(aid, a));
    if (a.audio && !audioIds.has(a.audio)) out.push(`${aid}: нет звукового файла «${a.audio}»`);
  }
  for (const h of list(lesson.hotspots)) {
    const where = `значок «${h.anchor}» на странице ${h.page}`;
    const act = h.activity ? acts.get(h.activity) : null;
    if (!Array.isArray(h.icons) || !h.icons.every((k) => ICONS.includes(k))) { out.push(`${where}: icons может содержать только ${ICONS.join(', ')}`); continue; }
    if (h.activity && !act) out.push(`${where}: задания ${h.activity} нет в этом уроке`);
    if (h.icons.includes('activity') && !(act && act.interactive !== false)) out.push(`${where}: значок activity ставится только к интерактивному заданию`);
    if (h.icons.includes('audio') && !(h.audio || h.choices)) out.push(`${where}: для значка audio не указан звук`);
    const used = [h.audio, ...list(h.choices).flatMap((c) => list(c.options).map((o) => o.audio))].filter(Boolean);
    for (const id of used) if (!audioIds.has(id)) out.push(`${where}: нет звукового файла «${id}»`);
  }
  for (const g of list(lesson.glossary)) {
    const where = `словарь, «${g.text}» (страница ${g.page})`;
    if ('hideMeaning' in g && typeof g.hideMeaning !== 'boolean') out.push(`${where}: hideMeaning может быть только true или false`);
    for (const k of ['text', 'ipa', 'ru', 'en']) {
      if (g.hideMeaning === true && (k === 'ru' || k === 'en')) { if (g[k]) out.push(`${where}: у этого слова перевод скрыт (hideMeaning), поле ${k} должно быть пустым`); } else if (!isText(g[k])) out.push(`${where}: не заполнено поле ${k}`);
    }
    if (g.audio && !audioIds.has(g.audio)) out.push(`${where}: нет звукового файла «${g.audio}»`);
  }
  return out;
}

// ---------------------------------------------------------------- putting the book together

export const spotKey = (h) => `${h.page}|${h.anchor}`;
export const wordKey = (g) => `${g.page}|${g.text}|${g.nth || 0}`;

export function readBook(root) {
  const src = readFileSync(join(root, 'site/data/book.js'), 'utf8');
  return JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));
}

/** { book, problems }: the published book with the texts of content/ in it. */
export function assemble(root = ROOT) {
  const problems = [];
  const read = (rel) => readJson(root, rel, problems);
  const base = readBook(root);
  const places = read('content/positions.json');
  const names = readdirSync(join(root, 'content/lessons')).filter((n) => n.endsWith('.json')).sort();
  const lessons = {};
  const hotspots = [];
  const glossary = [];
  const audioIds = new Set(Object.keys(base.audio));
  const owner = new Map();
  for (const id of Object.keys(base.lessons)) if (!names.includes(`${id}.json`)) problems.push(`content/lessons/${id}.json: файл урока удалён или переименован`);
  for (const name of names) {
    const rel = `content/lessons/${name}`;
    const ls = read(rel);
    if (!ls || !places) continue;
    const lid = name.slice(0, -5);
    const say = (text) => problems.push(`${rel}: ${text}`);
    if (!isObj(ls) || ls.id !== lid) { say(`поле id должно остаться «${lid}»`); continue; }
    const at = places[lid] || { hotspots: {}, glossary: {} };
    lessonProblems(ls, audioIds).forEach(say);
    for (const a of list(ls.activities)) {
      if (owner.has(a.id) && owner.get(a.id) !== lid) say(`id «${a.id}» уже есть в уроке ${owner.get(a.id)}`);
      owner.set(a.id, lid);
    }
    for (const h of list(ls.hotspots)) {
      const xy = h.at || at.hotspots[spotKey(h)];
      if (!xy) { say(`значок «${h.anchor}» на странице ${h.page}: место неизвестно. Не меняйте page и anchor, а для нового значка укажите "at": [x, y]`); continue; }
      const spot = { page: h.page, x: xy[0], y: xy[1], icons: h.icons || [], lesson: lid };
      for (const k of HOTSPOT_FIELDS) if (h[k]) spot[k] = h[k];
      hotspots.push(spot);
    }
    for (const g of list(ls.glossary)) {
      const hit = at.glossary[wordKey(g)];
      if (!hit) { say(`словарь, «${g.text}» (страница ${g.page}): этого слова нет среди выделенных на странице. Не меняйте page, text и nth`); continue; }
      const item = { page: g.page, rects: hit.rects, text: g.text, ipa: g.ipa, color: hit.color, lesson: lid };
      if (g.hideMeaning) item.hideMeaning = true;
      else { item.ru = g.ru; item.en = g.en; }
      if (g.audio) item.audio = g.audio;
      glossary.push(item);
    }
    const { hotspots: _h, glossary: _g, ...rest } = ls;
    rest.activities = list(ls.activities).map((a) => ({ ...a, rev: activityRev(a) }));
    lessons[lid] = rest;
  }

  const out = { ...base, lessons, hotspots, glossary };
  const has = (rel) => existsSync(join(root, rel));
  const bookJson = read('content/book.json');
  if (bookJson) { out.pages = bookJson.pages; out.toc = bookJson.toc; }
  if (has('content/titlepage.json')) {
    const tp = read('content/titlepage.json');
    if (tp) {
      out.titlepage = tp;
      for (const k of ['title', 'subtitle', 'badge', 'tagline']) if (!isText(tp[k])) problems.push(`content/titlepage.json: не заполнено поле ${k}`);
      const a = isObj(tp.author) ? tp.author : {};
      for (const k of ['by', 'name', 'photo', 'photoAlt']) if (!isText(a[k])) problems.push(`content/titlepage.json: не заполнено поле author.${k}`);
      if (isText(a.photo) && !has(`site/${a.photo}`)) problems.push(`content/titlepage.json: нет файла site/${a.photo}`);
      if (!isTextList(a.roles)) problems.push('content/titlepage.json: author.roles — это список текстов');
      for (const d of list(a.details)) if (!isText(d.label) || !isTextList(d.lines)) problems.push('content/titlepage.json: в author.details у каждой записи нужны label и lines');
      if (!list(tp.sections).length) problems.push('content/titlepage.json: нет разделов (sections)');
      for (const s of list(tp.sections)) {
        const blocksOk = list(s.blocks).every((b) => isObj(b) && Object.keys(b).length === 1 && ['p', 'h', 'ul', 'dl'].includes(Object.keys(b)[0]));
        if (!isText(s.heading) || !['a', 'b'].includes(s.page) || !blocksOk) problems.push(`content/titlepage.json: раздел «${s.heading || s.id}» записан неверно`);
      }
    }
  }
  const link = (v) => typeof v === 'string' && (v === '' || v.startsWith('https://'));
  if (has('content/feedback.json')) {
    const fb = read('content/feedback.json');
    if (fb && (!isText(fb.buttonLabel) || !link(fb.formUrl))) problems.push('content/feedback.json: нужны текст кнопки (buttonLabel) и ссылка https:// (formUrl)');
    else if (fb) out.feedback = { buttonLabel: fb.buttonLabel, formUrl: fb.formUrl.trim() };
  }
  if (has('content/feedback-final.json')) {
    const fb = read('content/feedback-final.json');
    if (fb && !link(fb.formUrl)) problems.push('content/feedback-final.json: formUrl должен начинаться с https://');
    else if (fb) {
      out.feedbackFinal = Object.fromEntries(FINAL_KEYS.filter((k) => k in fb).map((k) => [k, fb[k]]));
      out.feedbackFinal.formUrl = fb.formUrl.trim();
      out.feedbackFinal.entries = fb.entries || {};
    }
  }
  return { book: out, problems };
}

/** index.html with ?v=<content hash> on data/book.js, so browsers load the new version. */
function stamp(root) {
  const path = join(root, 'site/index.html');
  const v = createHash('sha1').update(readFileSync(join(root, 'site/data/book.js'))).digest('hex').slice(0, 8);
  const html = readFileSync(path, 'utf8');
  const next = html.replace(/(src="data\/book\.js)(?:\?v=[0-9a-f]*)?"/, `$1?v=${v}"`);
  if (next !== html) writeFileSync(path, next);
}

export function main(args = process.argv.slice(2), root = ROOT) {
  const { book, problems } = assemble(root);
  if (problems.length) {
    console.error(`\nКНИГА НЕ ОБНОВЛЕНА. Нужно исправить (${problems.length}):\n`);
    problems.forEach((p, i) => console.error(`  ${i + 1}. ${p}`));
    console.error('\nНа сайте осталась прежняя версия книги.\n');
    return 1;
  }
  if (!args.includes('--check')) {
    writeFileSync(join(root, 'site/data/book.js'), `window.BOOK = ${JSON.stringify(book)};\n`);
    stamp(root);
  }
  const n = Object.values(book.lessons).reduce((s, l) => s + l.activities.length, 0);
  console.log(`Всё в порядке: уроков и тестов ${Object.keys(book.lessons).length}, заданий ${n}, слов в словаре ${book.glossary.length}.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
