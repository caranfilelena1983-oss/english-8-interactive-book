// Auth core of the teacher library (Pages Functions), run with `node --test library/tests/`.
// Node has Web Crypto, Request/Response and FormData, so the functions run here unchanged;
// the KV namespace is a Map with expiry driven by a fake clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { signSession, verifySession, codeHash, codesEqual } from '../functions/_lib/session.js';
import { recordLogin, rateCheck, rateFail, normalizeEmail, usedCount, onlineCount, touchOnline,
  countTeachers, ONLINE_WINDOW, SEEN_STEP, USED_RECOUNT } from '../functions/_lib/kv.js';
import { onRequest as middleware } from '../functions/_middleware.js';
import { onRequestPost as login } from '../functions/api/login.js';
import { onRequest as logout } from '../functions/api/logout.js';
import { onRequestGet as stats } from '../functions/api/stats.js';
import { onRequestPost as ping, onRequestGet as pingGet } from '../functions/api/ping.js';

const SECRET = 'test-session-secret-0123456789abcdef';
const CODE = 'Liberty-Book8';
const DAY = 24 * 3600;

// ---- fake KV (Workers KV surface used by the code: get / put / list) ----
function fakeKV(clock = { now: () => Date.now() }) {
  const m = new Map();
  const alive = (k) => {
    const e = m.get(k);
    if (!e) return null;
    if (e.exp !== null && clock.now() >= e.exp * 1000) { m.delete(k); return null; }
    return e;
  };
  return {
    map: m,
    async get(k, type) {
      const e = alive(k);
      if (!e) return null;
      return type === 'json' ? JSON.parse(e.value) : e.value;
    },
    async put(k, value, opts = {}) {
      let exp = null;
      if (opts.expirationTtl) exp = Math.floor(clock.now() / 1000) + opts.expirationTtl;
      if (opts.expiration) exp = opts.expiration;
      m.set(k, { value: String(value), exp, metadata: opts.metadata ?? null });
    },
    async delete(k) { m.delete(k); },
    async list({ prefix = '', cursor, limit = 1000 } = {}) {
      const names = [...m.keys()].filter((k) => k.startsWith(prefix) && alive(k)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = names.slice(start, start + limit);
      const done = start + limit >= names.length;
      return {
        keys: page.map((name) => ({ name, metadata: m.get(name).metadata })),
        list_complete: done,
        cursor: done ? undefined : String(start + limit),
      };
    },
  };
}

function env(kv = fakeKV()) {
  return { ACCESS_CODE: CODE, SESSION_SECRET: SECRET, LOGINS: kv };
}

async function validCookie(e = env(), email = 't@school.md', iat = Math.floor(Date.now() / 1000)) {
  const token = await signSession({ e: email, iat, c: await codeHash(e.ACCESS_CODE) }, e.SESSION_SECRET);
  return `eb_session=${token}`;
}

function ctx(url, { cookie, env: e = env(), accept } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (accept) headers.Accept = accept;
  let nextCalled = 0;
  const c = {
    request: new Request(url, { headers }),
    env: e,
    data: {},
    next: async () => { nextCalled++; return new Response('THE FILE', { headers: { 'Cache-Control': 'public, max-age=14400' } }); },
  };
  Object.defineProperty(c, 'nextCalled', { get: () => nextCalled });
  return c;
}

function loginRequest(fields, { ip = '203.0.113.7', host = 'https://library.example' } = {}) {
  return new Request(`${host}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': ip },
    body: new URLSearchParams(fields).toString(),
  });
}

// ---------------------------------------------------------------- session

test('sign -> verify round-trip returns the payload', async () => {
  const payload = { e: 'a@b.md', iat: Math.floor(Date.now() / 1000), c: 'abcd' };
  const token = await signSession(payload, SECRET);
  assert.match(token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(await verifySession(token, SECRET), payload);
});

test('tampered payload or signature, wrong secret, garbage -> null', async () => {
  const token = await signSession({ e: 'a@b.md', iat: Math.floor(Date.now() / 1000), c: 'x' }, SECRET);
  const [p, s] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ e: 'evil@b.md', iat: Math.floor(Date.now() / 1000), c: 'x' })).toString('base64url');
  assert.equal(await verifySession(`${forged}.${s}`, SECRET), null);
  const flipped = s.slice(0, -2) + (s.at(-2) === 'A' ? 'B' : 'A') + s.at(-1);
  assert.equal(await verifySession(`${p}.${flipped}`, SECRET), null);
  assert.equal(await verifySession(token, 'another-secret'), null);
  for (const bad of ['', 'abc', 'a.b.c', '.', `${p}.`, null, undefined]) {
    assert.equal(await verifySession(bad, SECRET), null);
  }
});

test('session older than 30 days -> null; 29 days -> still valid', async () => {
  const now = Math.floor(Date.now() / 1000);
  const old = await signSession({ e: 'a@b.md', iat: now - 30 * DAY - 5, c: 'x' }, SECRET);
  assert.equal(await verifySession(old, SECRET), null);
  const recent = await signSession({ e: 'a@b.md', iat: now - 29 * DAY, c: 'x' }, SECRET);
  assert.ok(await verifySession(recent, SECRET));
});

test('codeHash: 16 hex chars, ignores case and surrounding spaces; codesEqual likewise', async () => {
  const h = await codeHash(CODE);
  assert.match(h, /^[0-9a-f]{16}$/);
  assert.equal(await codeHash(`  ${CODE.toUpperCase()} `), h);
  assert.notEqual(await codeHash('other-code'), h);
  assert.equal(await codesEqual(' liberty-book8 ', CODE), true);
  assert.equal(await codesEqual('liberty-book7', CODE), false);
  assert.equal(await codesEqual('', CODE), false);
});

// ---------------------------------------------------------------- KV

test('recordLogin lowercases/trims the e-mail and increments one record', async () => {
  const kv = fakeKV();
  assert.equal(normalizeEmail('  Teacher.One@School.MD '), 'teacher.one@school.md');
  const a = await recordLogin(kv, '  Teacher.One@School.MD ', '2030-11-29T08:00:00.000Z');
  assert.deepEqual(a, { email: 'teacher.one@school.md', first: '2030-11-29T08:00:00.000Z', last: '2030-11-29T08:00:00.000Z', count: 1 });
  const b = await recordLogin(kv, 'teacher.one@school.md', '2030-11-30T09:30:00.000Z');
  assert.deepEqual(b, { email: 'teacher.one@school.md', first: '2030-11-29T08:00:00.000Z', last: '2030-11-30T09:30:00.000Z', count: 2 });
  assert.deepEqual([...kv.map.keys()], ['u:teacher.one@school.md']);
  assert.deepEqual(await kv.get('u:teacher.one@school.md', 'json'), b);
});

test('rateCheck blocks after 10 failures per IP and frees the IP after 15 minutes', async () => {
  let t = Date.UTC(2030, 10, 29, 8);
  const clock = { now: () => t };
  const kv = fakeKV(clock);
  for (let i = 0; i < 9; i++) await rateFail(kv, '1.2.3.4', t);
  assert.equal((await rateCheck(kv, '1.2.3.4', t)).blocked, false);
  await rateFail(kv, '1.2.3.4', t);
  assert.equal((await rateCheck(kv, '1.2.3.4', t)).blocked, true);
  assert.equal((await rateCheck(kv, '5.6.7.8', t)).blocked, false, 'other IPs unaffected');
  t += 14 * 60 * 1000;
  await rateFail(kv, '1.2.3.4', t); // more failures do not extend the window
  assert.equal((await rateCheck(kv, '1.2.3.4', t)).blocked, true);
  t += 61 * 1000; // 15 min 1 s after the first failure
  assert.equal((await rateCheck(kv, '1.2.3.4', t)).blocked, false);
});

// ---------------------------------------------------------------- middleware

test('guarded book files without a cookie: never the file (403 for assets, 302 to / for pages)', async () => {
  for (const path of ['/books/english-8/pages/p010.jpg', '/books/english-8/data/book.js', '/books/english-8/audio/1.mp3',
    '/BOOKS/english-8/data/book.js', '/%62ooks/english-8/data/book.js', '//books/english-8/data/book.js',
    '/assets/..%2fbooks/english-8/data/book.js', '/api/export', '/api/export.js']) {
    const c = ctx(`https://library.example${path}`);
    const res = await middleware(c);
    assert.equal(res.status, 403, path);
    assert.equal(c.nextCalled, 0, path);
    assert.doesNotMatch(await res.text(), /THE FILE/);
  }
  for (const path of ['/library', '/library.html', '/books/english-8/', '/books/english-8/index.html', '/books/english-8']) {
    const c = ctx(`https://library.example${path}`);
    const res = await middleware(c);
    assert.equal(res.status, 302, path);
    assert.equal(res.headers.get('Location'), '/', path);
    assert.equal(c.nextCalled, 0, path);
  }
});

test('guarded paths with a valid cookie -> next(), marked private', async () => {
  const e = env();
  for (const path of ['/library', '/books/english-8/pages/p010.jpg', '/books/english-8/data/book.js']) {
    const c = ctx(`https://library.example${path}`, { cookie: `other=1; ${await validCookie(e)}; x=y`, env: e });
    const res = await middleware(c);
    assert.equal(res.status, 200, path);
    assert.equal(await res.text(), 'THE FILE');
    assert.equal(c.nextCalled, 1);
    assert.match(res.headers.get('Cache-Control'), /private/);
    assert.equal(c.data.session.e, 't@school.md');
  }
});

test('public paths pass without a cookie', async () => {
  for (const path of ['/', '/index.html', '/assets/site.css', '/assets/books.json', '/api/login', '/api/logout']) {
    const c = ctx(`https://library.example${path}`);
    const res = await middleware(c);
    assert.equal(res.status, 200, path);
    assert.equal(c.nextCalled, 1, path);
  }
});

test('the login page sends an already signed-in teacher straight to the library', async () => {
  const e = env();
  const res = await middleware(ctx('https://library.example/', { cookie: await validCookie(e), env: e }));
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), '/library');
});

test('cookie signed under an old code is treated as logged out after the code changes', async () => {
  const oldEnv = env();
  const cookie = await validCookie(oldEnv);
  const newEnv = { ...oldEnv, ACCESS_CODE: 'Brooklyn-Book9' };
  const c = ctx('https://library.example/books/english-8/data/book.js', { cookie, env: newEnv });
  const res = await middleware(c);
  assert.equal(res.status, 403);
  assert.equal(c.nextCalled, 0);
  const page = await middleware(ctx('https://library.example/library', { cookie, env: newEnv }));
  assert.equal(page.status, 302);
});

test('expired, forged or wrongly-signed cookies are treated as logged out', async () => {
  const e = env();
  const old = await validCookie(e, 't@school.md', Math.floor(Date.now() / 1000) - 31 * DAY);
  const otherSecret = await validCookie({ ...e, SESSION_SECRET: 'nope' });
  for (const cookie of [old, otherSecret, 'eb_session=garbage', 'eb_session=']) {
    const c = ctx('https://library.example/books/english-8/pages/p010.jpg', { cookie, env: e });
    assert.equal((await middleware(c)).status, 403, cookie);
    assert.equal(c.nextCalled, 0);
  }
});

test('missing secrets fail closed', async () => {
  const e = env();
  const cookie = await validCookie(e);
  const c = ctx('https://library.example/books/english-8/data/book.js', { cookie, env: { ...e, SESSION_SECRET: undefined } });
  assert.equal((await middleware(c)).status, 403);
  const c2 = ctx('https://library.example/books/english-8/data/book.js', { cookie, env: { ...e, ACCESS_CODE: '' } });
  assert.equal((await middleware(c2)).status, 403);
});

// ---------------------------------------------------------------- login / logout

test('login with the right code -> 302 /library + session cookie, login recorded', async () => {
  const e = env();
  const res = await login({ request: loginRequest({ email: '  Ana.Popescu@School.MD ', code: ' liberty-book8 ' }), env: e });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), '/library');
  const sc = res.headers.get('Set-Cookie');
  assert.match(sc, /^eb_session=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+;/);
  assert.match(sc, /HttpOnly/);
  assert.match(sc, /SameSite=Lax/);
  assert.match(sc, /Max-Age=2592000/);
  assert.match(sc, /Path=\//);
  assert.match(sc, /Secure/);
  const token = sc.split(';')[0].slice('eb_session='.length);
  const payload = await verifySession(token, SECRET);
  assert.equal(payload.e, 'ana.popescu@school.md');
  assert.equal(payload.c, await codeHash(CODE));
  const rec = await e.LOGINS.get('u:ana.popescu@school.md', 'json');
  assert.equal(rec.count, 1);
  // the new cookie opens the book
  const c = ctx('https://library.example/books/english-8/pages/p010.jpg', { cookie: sc.split(';')[0], env: e });
  assert.equal((await middleware(c)).status, 200);
});

test('cookie has no Secure flag on localhost (wrangler pages dev)', async () => {
  const res = await login({ request: loginRequest({ email: 'a@b.md', code: CODE }, { host: 'http://localhost:8788' }), env: env() });
  assert.doesNotMatch(res.headers.get('Set-Cookie'), /Secure/);
});

test('wrong code -> 302 /?err=code, a rate fail, no cookie, no login record', async () => {
  const e = env();
  const res = await login({ request: loginRequest({ email: 'a@b.md', code: 'wrong' }), env: e });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), '/?err=code');
  assert.equal(res.headers.get('Set-Cookie'), null);
  assert.deepEqual((await e.LOGINS.get('rl:203.0.113.7', 'json')).n, 1);
  assert.equal(await e.LOGINS.get('u:a@b.md'), null);
});

test('bad e-mail -> 302 /?err=email, no cookie', async () => {
  for (const email of ['', 'not-an-email', 'a@b', 'a b@c.md', 'x'.repeat(250) + '@b.md']) {
    const res = await login({ request: loginRequest({ email, code: CODE }), env: env() });
    assert.equal(res.headers.get('Location'), '/?err=email', email);
    assert.equal(res.headers.get('Set-Cookie'), null);
  }
});

test('rate limit: the 11th attempt is blocked even with the right code, until the window ends', async () => {
  const realNow = Date.now;
  let t = Date.UTC(2030, 10, 29, 8);
  Date.now = () => t;
  try {
    const e = env(fakeKV({ now: () => t }));
    for (let i = 1; i <= 10; i++) {
      const res = await login({ request: loginRequest({ email: 'a@b.md', code: `guess${i}` }), env: e });
      assert.equal(res.headers.get('Location'), '/?err=code', `attempt ${i}`);
    }
    const blocked = await login({ request: loginRequest({ email: 'a@b.md', code: CODE }), env: e });
    assert.equal(blocked.headers.get('Location'), '/?err=rate');
    assert.equal(blocked.headers.get('Set-Cookie'), null);
    const otherIp = await login({ request: loginRequest({ email: 'a@b.md', code: CODE }, { ip: '198.51.100.1' }), env: e });
    assert.equal(otherIp.headers.get('Location'), '/library');
    t += 15 * 60 * 1000 + 1000;
    const later = await login({ request: loginRequest({ email: 'a@b.md', code: CODE }), env: e });
    assert.equal(later.headers.get('Location'), '/library');
  } finally {
    Date.now = realNow;
  }
});

test('logout clears the cookie and goes to the login page', async () => {
  const res = await logout({ request: new Request('https://library.example/api/logout'), env: env() });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), '/');
  assert.match(res.headers.get('Set-Cookie'), /^eb_session=;.*Max-Age=0/);
});

// ---------------------------------------------------------------- review fixes

function ctxNext(url, { cookie, env: e = env(), res } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  let nextCalled = 0;
  const c = { request: new Request(url, { headers }), env: e, data: {}, next: async () => { nextCalled++; return res(); } };
  Object.defineProperty(c, 'nextCalled', { get: () => nextCalled });
  return c;
}

test('a double-encoded dot segment under /assets/ is not treated as public', async () => {
  for (const path of ['/assets/%252e%252e%252fbooks%252fenglish-8%252fdata%252fbook.js', '/assets/%252e%252e/books/english-8/data/book.js']) {
    const c = ctx(`https://library.example${path}`);
    const res = await middleware(c);
    assert.equal(res.status, 403, path);
    assert.equal(c.nextCalled, 0, path);
  }
});

test('guarded responses keep a no-store set by the function (the profile, a report)', async () => {
  const e = env();
  const c = ctxNext('https://library.example/api/profile', {
    cookie: await validCookie(e), env: e,
    res: () => new Response('{}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }),
  });
  const res = await middleware(c);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
});

test('guarded cache policy: pages revalidate, stamped files and media are kept in the browser cache', async () => {
  const e = env();
  const cookie = await validCookie(e);
  const cases = [
    ['/books/english-8/', 'text/html; charset=utf-8', /^private, no-cache$/],
    ['/library', 'text/html; charset=utf-8', /^private, no-cache$/],
    ['/books/english-8/js/reader/reader.js?v=4341ab63', 'application/javascript', /^private, max-age=31536000, immutable$/],
    ['/books/english-8/css/reader.css?v=8b7eaaee', 'text/css', /^private, max-age=31536000, immutable$/],
    ['/books/english-8/pages/p010.jpg', 'image/jpeg', /^private, max-age=86400$/],
    ['/books/english-8/audio/u1l1-reading.mp3', 'audio/mpeg', /^private, max-age=86400$/],
    ['/books/english-8/audio/index.json', 'application/json', /^private, no-cache$/],
  ];
  for (const [path, type, want] of cases) {
    const c = ctxNext(`https://library.example${path}`, {
      cookie, env: e,
      res: () => new Response('x', { headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=0, must-revalidate' } }),
    });
    assert.match((await middleware(c)).headers.get('Cache-Control'), want, path);
  }
});

function brokenKV() {
  const fail = async () => { throw new Error('KV daily limit exceeded'); };
  return { get: fail, put: fail, list: fail, delete: fail };
}

test('login still works when KV fails (e.g. the free daily write limit is used up)', async () => {
  const e = env(brokenKV());
  const ok = await login({ request: loginRequest({ email: 'a@b.md', code: CODE }), env: e });
  assert.equal(ok.headers.get('Location'), '/library');
  assert.match(ok.headers.get('Set-Cookie'), /^eb_session=/);
  const bad = await login({ request: loginRequest({ email: 'a@b.md', code: 'wrong' }), env: e });
  assert.equal(bad.headers.get('Location'), '/?err=code');
});

// ---------------------------------------------------------------- public counters

test('usedCount: the number of different teachers; stored, bumped by a new teacher, recounted hourly', async () => {
  const clock = { t: 1_800_000_000_000, now() { return this.t; } };
  const kv = fakeKV(clock);
  assert.equal(await usedCount(kv, clock.t), 0);
  await recordLogin(kv, 'a@school.md', 'day 1');
  await recordLogin(kv, 'a@school.md', 'day 2');          // the same teacher again: still one
  await recordLogin(kv, 'B@school.md ', 'day 2');
  assert.equal(await countTeachers(kv), 2);
  assert.equal(await usedCount(kv, clock.t), 2, 'a new teacher shows at once');
  // a record that appeared without the counter knowing (lost update): fixed by the hourly recount
  await kv.put('u:c@school.md', JSON.stringify({ email: 'c@school.md', first: 'x', last: 'x', count: 1 }));
  assert.equal(await usedCount(kv, clock.t + 60_000), 2);
  assert.equal(await usedCount(kv, clock.t + (USED_RECOUNT + 1) * 1000), 3);
});

test('touchOnline / onlineCount: online for 10 minutes after the last sign of life, one write per 4 minutes', async () => {
  const kv = fakeKV();
  const t0 = 1_800_000_000_000;
  assert.equal(await onlineCount(kv, t0), 0);
  assert.equal(await touchOnline(kv, ' A@School.md', t0), true);
  assert.equal(await touchOnline(kv, 'a@school.md', t0 + 60_000), false, 'too soon: no second write');
  assert.equal(await touchOnline(kv, 'b@school.md', t0 + 60_000), true);
  assert.equal(await onlineCount(kv, t0 + 61_000), 2);
  assert.equal(await touchOnline(kv, 'a@school.md', t0 + SEEN_STEP * 1000), true);
  assert.equal(await onlineCount(kv, t0 + (ONLINE_WINDOW + 61) * 1000), 1, 'b has been silent for 10 minutes');
  assert.equal(await onlineCount(kv, t0 + (SEEN_STEP + ONLINE_WINDOW + 1) * 1000), 0);
  // silent teachers are dropped from the stored list on the next write
  await touchOnline(kv, 'c@school.md', t0 + 3 * ONLINE_WINDOW * 1000);
  assert.deepEqual(Object.keys(JSON.parse(kv.map.get('st:online').value)), ['c@school.md']);
  assert.equal(await touchOnline(kv, '', t0), false);
});

test('/api/stats is public and gives only the two numbers', async () => {
  const e = env();
  const c = ctx('https://lib.example/api/stats', { env: e });
  await middleware(c);
  assert.equal(c.nextCalled, 1, 'no cookie needed');
  let res = await stats({ env: e });
  assert.deepEqual(await res.json(), { online: 0, used: 0 });
  assert.match(res.headers.get('Content-Type'), /application\/json/);

  const signedIn = await login({ request: loginRequest({ email: 'Teacher@School.md', code: CODE }), env: e });
  assert.equal(signedIn.status, 302);
  res = await stats({ env: e });
  assert.deepEqual(await res.json(), { online: 1, used: 1 }, 'signing in counts at once');
});

test('/api/stats answers with zeros when KV fails or is not configured', async () => {
  const broken = { get: async () => { throw new Error('KV down'); }, put: async () => { throw new Error('KV down'); }, list: async () => { throw new Error('KV down'); } };
  assert.deepEqual(await (await stats({ env: { LOGINS: broken } })).json(), { online: 0, used: 0 });
  assert.deepEqual(await (await stats({ env: {} })).json(), { online: 0, used: 0 });
});

test('/api/ping needs a session; a signed-in teacher becomes "online"', async () => {
  const e = env();
  const anon = await middleware(ctx('https://lib.example/api/ping', { env: e }));
  assert.equal(anon.status, 403, 'guarded: strangers cannot make themselves count');
  const res = await ping({ env: e, data: { session: { e: 't@school.md' } } });
  assert.equal(res.status, 204);
  assert.equal(await onlineCount(e.LOGINS), 1);
  assert.equal((await ping({ env: e, data: {} })).status, 204, 'no session data: nothing counted, no error');
  assert.equal(await onlineCount(e.LOGINS), 1);
  assert.equal(pingGet().status, 405);
  const broken = { get: async () => { throw new Error('KV down'); }, put: async () => { throw new Error('KV down'); } };
  assert.equal((await ping({ env: { LOGINS: broken }, data: { session: { e: 't@school.md' } } })).status, 204);
});
