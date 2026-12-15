// Static checks: the site must run from file:// with classic scripts only.
// Run: node --test site/tests/
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SITE = path.join(__dirname, '..');
const INDEX = path.join(SITE, 'index.html');
const JS_DIR = path.join(SITE, 'js');

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function sources() {
  assert.ok(fs.existsSync(INDEX), 'site/index.html is missing');
  const files = [INDEX, ...walk(JS_DIR)];
  return files.map((f) => ({ name: path.relative(SITE, f), text: fs.readFileSync(f, 'utf8') }));
}

test('site/index.html exists and site/js holds scripts', () => {
  assert.ok(fs.existsSync(INDEX), 'site/index.html is missing');
  assert.ok(walk(JS_DIR).some((f) => f.endsWith('.js')), 'no .js files under site/js');
});

test('no type="module" anywhere', () => {
  for (const { name, text } of sources()) {
    assert.doesNotMatch(text, /type\s*=\s*["']?module/i, `${name} uses type="module"`);
  }
});

test('no fetch( calls', () => {
  for (const { name, text } of sources()) {
    assert.doesNotMatch(text, /\bfetch\s*\(/, `${name} calls fetch(`);
  }
});

test('no XMLHttpRequest', () => {
  for (const { name, text } of sources()) {
    assert.doesNotMatch(text, /XMLHttpRequest/, `${name} uses XMLHttpRequest`);
  }
});

test('no import statements at line start', () => {
  for (const { name, text } of sources()) {
    assert.doesNotMatch(text, /^\s*import\s/m, `${name} has an import statement`);
  }
});

test('index.html reserves placeholder buttons for later tasks (annotate, timer, bookmark)', () => {
  const html = fs.readFileSync(INDEX, 'utf8');
  for (const action of ['annotate', 'timer', 'bookmark']) {
    assert.match(html, new RegExp(`data-action="${action}"`), `no element with data-action="${action}"`);
  }
});

test('index.html loads book data before the reader, and every local script/stylesheet exists', () => {
  const html = fs.readFileSync(INDEX, 'utf8');
  // the build appends a cache-busting "?v=<hash>" (tools/stamp_assets.py): compare the bare paths
  const scripts = [...html.matchAll(/<script[^>]*\ssrc="([^"?]+)(?:\?v=[0-9a-f]+)?"/g)].map((m) => m[1]);
  const styles = [...html.matchAll(/<link[^>]*\shref="([^"?]+\.css)(?:\?v=[0-9a-f]+)?"/g)].map((m) => m[1]);
  const book = scripts.indexOf('data/book.js');
  const reader = scripts.indexOf('js/reader/reader.js');
  assert.ok(book >= 0, 'data/book.js not loaded');
  assert.ok(reader > book, 'js/reader/reader.js must load after data/book.js');
  for (const ref of [...scripts, ...styles]) {
    assert.doesNotMatch(ref, /^(https?:)?\/\//, `${ref} is not local (no CDN allowed)`);
    assert.ok(fs.existsSync(path.join(SITE, ref)), `${ref} referenced but missing`);
  }
});

test('index.html loads the page model and the title page before the reader (EB.extraPages)', () => {
  const html = fs.readFileSync(INDEX, 'utf8');
  const scripts = [...html.matchAll(/<script[^>]*\ssrc="([^"?]+)(?:\?v=[0-9a-f]+)?"/g)].map((m) => m[1]);
  const reader = scripts.indexOf('js/reader/reader.js');
  for (const f of ['js/reader/pages.js', 'js/reader/titlepage.js']) {
    const i = scripts.indexOf(f);
    assert.ok(i >= 0 && i < reader, f + ' must load before js/reader/reader.js');
    assert.ok(i > scripts.indexOf('data/book.js'), f + ' must load after data/book.js');
  }
});
