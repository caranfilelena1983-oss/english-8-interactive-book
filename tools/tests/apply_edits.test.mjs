import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemble, jsonProblem, main, readBook } from '../apply_edits.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const FILE = 'content/lessons/u1l1.json';

/** A small copy of the repository with one edit in it. */
function copy(t, edit = (s) => s, file = FILE) {
  const dir = mkdtempSync(join(tmpdir(), 'book-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'site/data'), { recursive: true });
  for (const p of ['content', 'site/data/book.js', 'site/index.html', 'site/images']) cpSync(join(ROOT, p), join(dir, p), { recursive: true });
  const before = readFileSync(join(dir, file), 'utf8');
  const after = edit(before);
  if (edit.length) writeFileSync(join(dir, file), after);
  return { dir, changed: after !== before };
}

function quiet(t) {
  const lines = [];
  t.mock.method(console, 'error', (x) => lines.push(x));
  t.mock.method(console, 'log', () => {});
  return lines;
}

test('the content as committed has no problems', () => {
  assert.deepEqual(assemble(ROOT).problems, []);
});

test('an edited answer, explanation and translation reach the book, nothing else changes', (t) => {
  quiet(t);
  const { dir, changed } = copy(t, (s) => s.replace('"accept": ["vital"]', '"accept": ["vital", "essential"]'));
  assert.ok(changed);
  const old = readBook(dir);
  const html = readFileSync(join(dir, 'site/index.html'), 'utf8');
  assert.equal(main([], dir), 0);
  const book = readBook(dir);
  const pick = (b) => b.lessons.u1l1.activities.find((a) => a.id === 'u1l1-ex6');
  assert.deepEqual(pick(book).items[0].accept, ['vital', 'essential']);
  assert.notEqual(pick(book).rev, pick(old).rev);
  assert.notEqual(readFileSync(join(dir, 'site/index.html'), 'utf8'), html);
  Object.assign(pick(book), pick(old));
  assert.deepEqual(book, old);
});

test('a broken file is named with its line and the book stays as it was', (t) => {
  const said = quiet(t);
  const { dir } = copy(t, (s) => s.replace('"accept": ["vital"],', '"accept": ["vital"]'));
  const before = readFileSync(join(dir, 'site/data/book.js'), 'utf8');
  assert.equal(main([], dir), 1);
  assert.equal(readFileSync(join(dir, 'site/data/book.js'), 'utf8'), before);
  assert.match(said.join('\n'), /content\/lessons\/u1l1\.json, строка \d+: здесь не хватает запятой/);
});

for (const [name, from, to, expected] of [
  ['an answer number past the options', /("options": \["tablet", "umbrella", "ice-cream"\], "answer": )1/, '$13', /u1l1-ex8, пункт 1: answer/],
  ['an empty accepted answer', '"accept": ["vital"]', '"accept": []', /u1l1-ex6, пункт 1: нет правильного ответа/],
  ['a changed lesson id', '"id": "u1l1", ', '"id": "u1l9", ', /поле id должно остаться/],
  ['an unknown recording', '"audio": "u1l1-ex7", "label"', '"audio": "nothing", "label"', /нет звукового файла «nothing»/],
]) {
  test(`refused: ${name}`, (t) => {
    const { dir, changed } = copy(t, (s) => s.replace(from, to));
    assert.ok(changed);
    assert.match(assemble(dir).problems.join('\n'), expected);
  });
}

test('the place of a JSON mistake is found exactly when there is one', () => {
  const src = readFileSync(join(ROOT, FILE), 'utf8');
  let seed = 7;
  const rnd = (n) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) % n;
  };
  let broken = 0;
  for (let i = 0; i < 1500; i++) {
    const at = rnd(src.length);
    const s = src.slice(0, at) + ['', '"', ',', '}', '\\', '\n', 'x', ']'][rnd(8)] + src.slice(at + rnd(2));
    let ok = true;
    try { JSON.parse(s); } catch { ok = false; broken++; }
    assert.equal(jsonProblem(s) === null, ok, `edit ${i} at ${at}`);
  }
  assert.ok(broken > 300);
});
