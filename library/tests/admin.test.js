// The administrator's panel and what feeds it (Pages Functions), run with `node --test library/tests/`:
// the administrator's own sign-in and password, the teachers' usage reports, the "where do you
// teach" profile, closing a teacher's access. Same fake KV as auth.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { signSession, codeHash } from '../functions/_lib/session.js';
import { recordLogin, touchOnline, onlineCount, cleanBatch, mergeActivity, dayOf, geoOf, saveProfile, getUser,
  isBlocked, teachersPage, TEACHERS_PAGE, DAYS_KEPT } from '../functions/_lib/kv.js';
import { getAdmin, passwordOk, PW_KEY } from '../functions/_lib/admin.js';
import { onRequest as middleware } from '../functions/_middleware.js';
import { onRequestPost as login } from '../functions/api/login.js';
import { onRequestPost as ping } from '../functions/api/ping.js';
import { onRequestPost as track, onRequestGet as trackGet } from '../functions/api/track.js';
import { onRequestGet as profileGet, onRequestPost as profilePost } from '../functions/api/profile.js';
import { onRequestPost as adminLogin } from '../functions/api/admin/login.js';
import { onRequest as adminLogout } from '../functions/api/admin/logout.js';
import { onRequestGet as adminData } from '../functions/api/admin/data.js';
import { onRequestPost as adminAction } from '../functions/api/admin/action.js';

const SECRET = 'test-session-secret-0123456789abcdef';
const CODE = 'Liberty-Book8';
const BOSS = 'head@school.md';
const PASSWORD = 'k7m2-pq9x-test-only';
const HOST = 'https://library.example';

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
      if (opts.metadata && Buffer.byteLength(JSON.stringify(opts.metadata)) > 1024) throw new Error('metadata too large');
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
  return { ACCESS_CODE: CODE, SESSION_SECRET: SECRET, ADMIN_EMAIL: BOSS, ADMIN_PASSWORD: PASSWORD, LOGINS: kv };
}

async function teacherCookie(e, email = 't@school.md') {
  const token = await signSession({ e: email, iat: Math.floor(Date.now() / 1000), c: await codeHash(e.ACCESS_CODE) }, e.SESSION_SECRET);
  return `eb_session=${token}`;
}

function form(path, fields, { ip = '203.0.113.7' } = {}) {
  return new Request(`${HOST}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': ip },
    body: new URLSearchParams(fields).toString(),
  });
}

/** Signs the administrator in; returns the Cookie header value. */
async function signIn(e, password = PASSWORD, email = BOSS) {
  const res = await adminLogin({ request: form('/api/admin/login', { email, password }), env: e });
  const set = res.headers.get('Set-Cookie');
  return { res, cookie: set ? set.split(';')[0] : null, set };
}

/** Runs a request through the guard; `fn` is the function behind it. */
async function through(e, request, fn) {
  const c = { request, env: e, data: {}, next: async () => fn({ request, env: e, data: c.data }) };
  return middleware(c);
}

function action(body, cookie, { origin = HOST } = {}) {
  const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' };
  if (cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;
  return new Request(`${HOST}/api/admin/action`, { method: 'POST', headers, body: JSON.stringify(body) });
}

function report(body, cookie) {
  return new Request(`${HOST}/api/track`, { method: 'POST', headers: { Cookie: cookie || '' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
}

// ---------------------------------------------------------------- the administrator's sign-in

test('the administrator signs in with the own e-mail and password and gets a cookie of their own', async () => {
  const e = env();
  const { res, cookie, set } = await signIn(e);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), '/admin');
  assert.match(set, /^eb_admin=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+; Path=\/; Max-Age=1209600; HttpOnly; SameSite=Strict; Secure$/);
  const admin = await getAdmin(new Request(`${HOST}/api/admin/data`, { headers: { Cookie: cookie } }), e);
  assert.equal(admin.e, BOSS);
  assert.equal(admin.r, 'admin');
  // the e-mail is not case-sensitive
  assert.equal((await signIn(e, PASSWORD, '  Head@School.MD ')).res.headers.get('Location'), '/admin');
});

test('wrong password, wrong e-mail, or the teachers\' access code: the same refusal, no cookie', async () => {
  for (const [email, password] of [[BOSS, 'not-the-password'], ['someone@school.md', PASSWORD], [BOSS, CODE], [BOSS, ''], ['', '']]) {
    const e = env();
    const { res, cookie } = await signIn(e, password, email);
    assert.equal(res.headers.get('Location'), '/admin?err=pass', `${email} / ${password}`);
    assert.equal(cookie, null);
    assert.equal((await e.LOGINS.get('rl:adm:203.0.113.7', 'json')).n, 1, 'counted as a failed attempt');
  }
});

test('ten failed attempts close the administrator\'s sign-in for that address for 15 minutes', async () => {
  const clock = { t: Date.parse('2030-12-01T08:00:00Z'), now() { return this.t; } };
  const e = env(fakeKV(clock));
  const real = Date.now;
  Date.now = () => clock.t;
  try {
    for (let i = 0; i < 10; i++) assert.equal((await signIn(e, 'guess-' + i)).res.headers.get('Location'), '/admin?err=pass');
    assert.equal((await signIn(e)).res.headers.get('Location'), '/admin?err=rate', 'the right password is refused too');
    clock.t += 16 * 60 * 1000;
    assert.equal((await signIn(e)).res.headers.get('Location'), '/admin');
  } finally { Date.now = real; }
});

test('no administrator e-mail or no password configured: nobody gets in', async () => {
  for (const drop of ['ADMIN_EMAIL', 'ADMIN_PASSWORD', 'SESSION_SECRET']) {
    const e = env();
    delete e[drop];
    const { res, cookie } = await signIn(e);
    assert.equal(res.headers.get('Location'), '/admin?err=off', drop);
    assert.equal(cookie, null);
  }
  const e = env();
  const { cookie } = await signIn(e);
  delete e.ADMIN_EMAIL;
  assert.equal(await getAdmin(new Request(`${HOST}/api/admin/data`, { headers: { Cookie: cookie } }), e), null, 'a removed administrator is out');
});

test('the administrator\'s sign-in fails closed when KV is down', async () => {
  const e = env({ get: async () => { throw new Error('KV down'); }, put: async () => { throw new Error('KV down'); } });
  const { res, cookie } = await signIn(e);
  assert.equal(res.headers.get('Location'), '/admin?err=later');
  assert.equal(cookie, null);
});

test('the panel\'s data and files need the administrator\'s cookie; a teacher session does not open them', async () => {
  const e = env();
  const teacher = await teacherCookie(e);
  const { cookie } = await signIn(e);
  for (const path of ['/api/admin/data', '/api/admin/action', '/admin-data/english-8.json', '/api/admin/anything', '/API/Admin/data']) {
    for (const c of [null, teacher, 'eb_admin=forged.token', cookie.replace('eb_admin=', 'eb_session=')]) {
      let called = 0;
      const res = await middleware({
        request: new Request(`${HOST}${path}`, { headers: c ? { Cookie: c } : {} }), env: e, data: {},
        next: async () => { called++; return new Response('SECRET'); },
      });
      assert.equal(res.status, 401, `${path} with ${c && c.slice(0, 12)}`);
      assert.equal(called, 0);
      assert.equal(await res.text(), '{"error":"auth"}');
    }
  }
  const data = {};
  const ok = await middleware({
    request: new Request(`${HOST}/api/admin/data`, { headers: { Cookie: cookie } }), env: e, data,
    next: async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }),
  });
  assert.equal(ok.status, 200);
  assert.equal(data.admin.e, BOSS);
  assert.equal(ok.headers.get('Cache-Control'), 'no-store');
});

test('the page /admin itself is public (it only shows the sign-in form); the admin cookie is not a teacher session', async () => {
  const e = env();
  let called = 0;
  const page = await middleware({ request: new Request(`${HOST}/admin`), env: e, data: {}, next: async () => { called++; return new Response('<form>'); } });
  assert.equal(page.status, 200);
  assert.equal(called, 1);
  const { cookie } = await signIn(e);
  for (const c of [cookie, cookie.replace('eb_admin=', 'eb_session=')]) {
    const res = await middleware({ request: new Request(`${HOST}/library`, { headers: { Cookie: c } }), env: e, data: {}, next: async () => new Response('BOOKS') });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('Location'), '/');
  }
});

test('signing out clears the administrator\'s cookie', async () => {
  const res = adminLogout({ request: new Request(`${HOST}/api/admin/logout`) });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), '/admin');
  assert.match(res.headers.get('Set-Cookie'), /^eb_admin=; Path=\/; Max-Age=0; HttpOnly; SameSite=Strict; Secure$/);
});

// ---------------------------------------------------------------- the administrator's password

test('changing the password: needs the current one, keeps only a hash, signs other devices out', async () => {
  const e = env();
  const { cookie } = await signIn(e);
  const call = (body, c = cookie) => through(e, action(body, c), adminAction);

  const wrong = await call({ action: 'password', current: 'nope', next: 'a-brand-new-password' });
  assert.equal(wrong.status, 400);
  assert.deepEqual(await wrong.json(), { error: 'current' });
  const short = await call({ action: 'password', current: PASSWORD, next: 'short' });
  assert.deepEqual(await short.json(), { error: 'short' });
  assert.equal(await e.LOGINS.get(PW_KEY), null, 'nothing stored yet');

  const done = await call({ action: 'password', current: PASSWORD, next: 'Новый пароль 77!' });
  assert.equal(done.status, 200);
  assert.deepEqual(await done.json(), { ok: true });
  const fresh = done.headers.get('Set-Cookie').split(';')[0];
  assert.match(fresh, /^eb_admin=/);

  const stored = await e.LOGINS.get(PW_KEY);
  assert.doesNotMatch(stored, /Новый пароль/);
  assert.match(JSON.parse(stored).hash, /^[0-9a-f]{64}$/);

  const req = (c) => new Request(`${HOST}/api/admin/data`, { headers: { Cookie: c } });
  assert.equal(await getAdmin(req(cookie), e), null, 'the cookie of the old password is dead');
  assert.equal((await getAdmin(req(fresh), e)).e, BOSS, 'this device stays signed in');
  assert.equal(await passwordOk(e, PASSWORD), false, 'the first password no longer works');
  assert.equal((await signIn(e)).res.headers.get('Location'), '/admin?err=pass');
  assert.equal((await signIn(e, 'Новый пароль 77!')).res.headers.get('Location'), '/admin');

  await e.LOGINS.delete(PW_KEY);
  assert.equal(await passwordOk(e, PASSWORD), true, 'removing the stored hash brings the configured password back');
});

test('admin actions are refused from another site, without JSON, or with an unknown action', async () => {
  const e = env();
  const { cookie } = await signIn(e);
  for (const origin of [null, 'https://evil.example']) {
    const res = await through(e, action({ action: 'delete', email: 't@school.md' }, cookie, { origin }), adminAction);
    assert.equal(res.status, 403);
  }
  assert.equal((await through(e, action({ action: 'explode' }, cookie), adminAction)).status, 400);
  assert.equal((await through(e, action({ action: 'block', email: 'not an e-mail' }, cookie), adminAction)).status, 400);
  const junk = new Request(`${HOST}/api/admin/action`, { method: 'POST', headers: { Cookie: cookie, Origin: HOST }, body: 'not json' });
  assert.equal((await through(e, junk, adminAction)).status, 400);
  assert.equal((await through(e, action({ action: 'delete', email: 't@school.md' }, null), adminAction)).status, 401, 'no cookie');
});

// ---------------------------------------------------------------- closing a teacher's access

test('a blocked teacher cannot sign in, is signed out at the next sign of life, and can be let back in', async () => {
  const e = env();
  const { cookie } = await signIn(e);
  const teacher = 'gone@school.md';
  await recordLogin(e.LOGINS, teacher, '2030-12-01T08:00:00.000Z');
  await touchOnline(e.LOGINS, teacher);
  assert.equal(await onlineCount(e.LOGINS), 1);

  const res = await through(e, action({ action: 'block', email: ' Gone@School.md ' }, cookie), adminAction);
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys((await res.json()).blocked), [teacher]);
  assert.equal(await isBlocked(e.LOGINS, teacher), true);
  assert.equal(await onlineCount(e.LOGINS), 0, 'off the online list at once');

  const tried = await login({ request: form('/api/login', { email: teacher, code: CODE }), env: e });
  assert.equal(tried.headers.get('Location'), '/?err=blocked');
  assert.equal(tried.headers.get('Set-Cookie'), null);
  assert.equal((await getUser(e.LOGINS, teacher)).count, 1, 'not counted as a sign-in');

  const pinged = await ping({ request: new Request(`${HOST}/api/ping`, { method: 'POST' }), env: e, data: { session: { e: teacher } } });
  assert.equal(pinged.status, 401);
  assert.match(pinged.headers.get('Set-Cookie'), /^eb_session=; .*Max-Age=0/);
  const reported = await track({ request: report({ book: 'english-8', id: 'r1', ex: { 'u1l1-ex2': { o: 1 } } }), env: e, data: { session: { e: teacher } } });
  assert.equal(reported.status, 401);
  assert.equal(await e.LOGINS.get(`act:${teacher}`), null, 'nothing recorded for a blocked teacher');

  // others are not affected
  assert.equal((await login({ request: form('/api/login', { email: 'other@school.md', code: CODE }), env: e })).headers.get('Location'), '/library');

  await through(e, action({ action: 'unblock', email: teacher }, cookie), adminAction);
  assert.equal(await isBlocked(e.LOGINS, teacher), false);
  assert.equal((await login({ request: form('/api/login', { email: teacher, code: CODE }), env: e })).headers.get('Location'), '/library');
});

test('the administrator cannot block their own e-mail', async () => {
  const e = env();
  const { cookie } = await signIn(e);
  const res = await through(e, action({ action: 'block', email: BOSS }, cookie), adminAction);
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'self' });
});

// ---------------------------------------------------------------- what teachers used

test('cleanBatch keeps only well-formed numbers of well-formed ids', () => {
  assert.deepEqual(cleanBatch({ book: 'english-8', id: 'b1', ex: {
    'u1l1-ex2': { o: 2, c: 3, b: 4, t: 5, k: 1, a: 7, junk: 9 },
    'u1l1-ex3': { o: '1', c: -5, b: 9, t: 6 },            // best never above the total
    'u1l1-ex4': { o: 1e9, a: 2.9 },                        // capped, whole
    'u1l1-ex5': {}, 'u1l1-ex6': { b: 3 }, 'u1l1-ex7': null, 'bad id': { o: 1 }, '<script>': { o: 1 },
  } }), { book: 'english-8', id: 'b1', ex: {
    'u1l1-ex2': { o: 2, c: 3, k: 1, a: 7, t: 5, b: 4 },
    'u1l1-ex3': { o: 1, t: 6, b: 6 },
    'u1l1-ex4': { o: 1000, a: 2 },
  } });
  for (const bad of [null, 'x', [], {}, { book: 'english-8', id: 'b1' }, { book: '../etc', id: 'b1', ex: { a: { o: 1 } } },
    { book: 'english-8', id: '', ex: { a: { o: 1 } } }, { book: 'english-8', id: 'b1', ex: { 'bad id': { o: 1 } } }]) {
    assert.equal(cleanBatch(bad), null, JSON.stringify(bad));
  }
  const many = {};
  for (let i = 0; i < 600; i++) many[`a${i}`] = { o: 1 };
  assert.equal(Object.keys(cleanBatch({ book: 'b', id: 'x', ex: many }).ex).length, 400, 'one report carries at most 400 activities');
});

test('mergeActivity adds up reports, keeps the best result, the last day and a per-day total', async () => {
  const kv = fakeKV();
  const t1 = Date.parse('2030-12-01T09:00:00Z');
  const t2 = Date.parse('2030-12-03T22:30:00Z');   // 00:30 on the 4th in Moldova
  assert.equal(dayOf(t1), '2030-12-01');
  assert.equal(dayOf(t2), '2030-12-04');
  const who = ' Ana@School.md ';
  assert.equal(await mergeActivity(kv, who, cleanBatch({ book: 'english-8', id: 'r1', ex: { 'u1l1-ex2': { o: 1, c: 2, b: 3, t: 6 }, 'u1l1-ex5': { k: 1 } } }), t1), true);
  assert.equal(await mergeActivity(kv, who, cleanBatch({ book: 'english-8', id: 'r2', ex: { 'u1l1-ex2': { o: 1, c: 1, b: 6, t: 6, a: 2 } } }), t2), true);
  // a worse later result does not replace the best one
  assert.equal(await mergeActivity(kv, who, cleanBatch({ book: 'english-8', id: 'r3', ex: { 'u1l1-ex2': { c: 1, b: 1, t: 6 } } }), t2), true);
  const rec = await kv.get('act:ana@school.md', 'json');
  assert.deepEqual(rec.books['english-8'].ex, {
    'u1l1-ex2': { o: 2, c: 4, b: 6, t: 6, d: '2030-12-04', a: 2 },
    'u1l1-ex5': { k: 1, d: '2030-12-01' },
  });
  assert.deepEqual(rec.days, { '2030-12-01': 4, '2030-12-04': 5 });
  assert.equal(rec.upd, '2030-12-03T22:30:00.000Z');
  assert.equal(rec.email, 'ana@school.md');
});

test('a report that arrives twice is counted once', async () => {
  const kv = fakeKV();
  const batch = cleanBatch({ book: 'english-8', id: 'same', ex: { 'u1l1-ex2': { c: 1, b: 2, t: 4 } } });
  assert.equal(await mergeActivity(kv, 'a@b.md', batch), true);
  assert.equal(await mergeActivity(kv, 'a@b.md', batch), false);
  assert.equal((await kv.get('act:a@b.md', 'json')).books['english-8'].ex['u1l1-ex2'].c, 1);
});

test('only the last 120 days with activity are kept', async () => {
  const kv = fakeKV();
  const start = Date.parse('2030-01-01T10:00:00Z');
  for (let i = 0; i < DAYS_KEPT + 5; i++) {
    await mergeActivity(kv, 'a@b.md', cleanBatch({ book: 'b', id: `r${i}`, ex: { x: { o: 1 } } }), start + i * 86400000);
  }
  const days = Object.keys((await kv.get('act:a@b.md', 'json')).days).sort();
  assert.equal(days.length, DAYS_KEPT);
  assert.equal(days[0], '2030-01-06');
});

test('/api/track: 204 for a report, 400 for junk, 413 when huge, 503 when it cannot be saved, signed-in teachers only', async () => {
  const e = env();
  const data = { session: { e: 't@school.md' } };
  const good = { book: 'english-8', id: 'r1', ex: { 'u1l1-ex2': { o: 1, c: 1, b: 5, t: 5 } } };
  assert.equal((await track({ request: report(good), env: e, data })).status, 204);
  assert.equal((await track({ request: report(good), env: e, data })).status, 204, 'the same report again: fine, not counted twice');
  assert.equal((await e.LOGINS.get('act:t@school.md', 'json')).books['english-8'].ex['u1l1-ex2'].c, 1);
  for (const junk of ['', 'not json', '[]', '{"book":"english-8"}', JSON.stringify({ book: 'english-8', id: 'r2', ex: { 'bad id': { o: 1 } } })]) {
    assert.equal((await track({ request: report(junk), env: e, data })).status, 400, junk);
  }
  assert.equal((await track({ request: report('x'.repeat(70000)), env: e, data })).status, 413);
  const down = { ...e, LOGINS: { get: async () => { throw new Error('KV daily limit exceeded'); }, put: async () => { throw new Error('KV daily limit exceeded'); } } };
  assert.equal((await track({ request: report({ ...good, id: 'r9' }), env: down, data })).status, 503, 'the book will send it again later');
  assert.equal(trackGet().status, 405);

  let called = 0;
  const anon = await middleware({ request: report(good), env: e, data: {}, next: async () => { called++; return new Response(null, { status: 204 }); } });
  assert.equal(anon.status, 403);
  assert.equal(called, 0);
  const { cookie } = await signIn(e);
  const asAdmin = await middleware({ request: report(good, cookie), env: e, data: {}, next: async () => { called++; return new Response(null, { status: 204 }); } });
  assert.equal(asAdmin.status, 403, 'the administrator cookie is not a teacher');
});

// ---------------------------------------------------------------- where the teacher works

test('the library asks for the district and locality once; the answer stays through later sign-ins', async () => {
  const e = env();
  const email = 'maria@school.md';
  const data = { session: { e: email } };
  await login({ request: form('/api/login', { email, code: CODE }), env: e });
  assert.deepEqual(await (await profileGet({ env: e, data })).json(), { district: '', locality: '', name: '', need: true });

  const post = (body) => profilePost({ request: new Request(`${HOST}/api/profile`, { method: 'POST', body: JSON.stringify(body) }), env: e, data });
  assert.equal((await post({ district: 'Comrat', locality: '   ' })).status, 400, 'the locality is required');
  assert.equal((await post({ locality: 'Congaz' })).status, 400, 'the district is required');
  const saved = await post({ district: ' Comrat ', locality: 'Congaz\n<b>', name: 'Maria  Popa', extra: 'ignored' });
  assert.deepEqual(await saved.json(), { district: 'Comrat', locality: 'Congaz <b>', name: 'Maria Popa', need: false });
  assert.equal((await (await profileGet({ env: e, data })).json()).need, false);

  await login({ request: form('/api/login', { email, code: CODE }), env: e });
  const rec = await getUser(e.LOGINS, email);
  assert.equal(rec.count, 2);
  assert.equal(rec.locality, 'Congaz <b>');
  assert.equal(rec.name, 'Maria Popa');
  assert.deepEqual(e.LOGINS.map.get(`u:${email}`).metadata, rec, 'the list shows it without reading every record');
});

test('the place the network reports at sign-in is kept as a hint', async () => {
  const kv = fakeKV();
  assert.equal(geoOf({ cf: { city: 'Comrat', region: 'Găgăuzia', country: 'MD' } }), 'Comrat, Găgăuzia, MD');
  assert.equal(geoOf({ cf: { country: 'MD' } }), 'MD');
  assert.equal(geoOf({}), '');
  await recordLogin(kv, 'a@b.md', '2030-12-01T08:00:00.000Z', 'Comrat, Găgăuzia, MD');
  const again = await recordLogin(kv, 'a@b.md', '2030-12-02T08:00:00.000Z', '');
  assert.equal(again.geo, 'Comrat, Găgăuzia, MD', 'an empty report does not erase the last known place');
});

test('a profile too long for KV metadata is still saved and listed', async () => {
  const kv = fakeKV();
  const email = `${'x'.repeat(240)}@school.md`;
  await recordLogin(kv, email, '2030-12-01T08:00:00.000Z', `${'Щ'.repeat(60)}, ${'Ш'.repeat(60)}, MD`);
  const rec = await saveProfile(kv, email, { district: 'Ж'.repeat(60), locality: 'Я'.repeat(80), name: 'Ю'.repeat(80) }, '2030-12-01T08:00:00.000Z');
  assert.equal(kv.map.get(`u:${email}`).metadata, null);
  assert.deepEqual((await teachersPage(kv)).teachers, [{ ...rec, act: null }]);
});

// ---------------------------------------------------------------- the panel's data

test('/api/admin/data: teachers with their profile and usage, who is online, who is blocked', async () => {
  const e = env();
  const { cookie } = await signIn(e);
  await recordLogin(e.LOGINS, 'a@school.md', '2030-12-01T08:00:00.000Z', 'Comrat, Găgăuzia, MD');
  await saveProfile(e.LOGINS, 'a@school.md', { district: 'Comrat', locality: 'Congaz', name: 'Ana' }, '2030-12-01T08:00:00.000Z');
  await recordLogin(e.LOGINS, 'b@school.md', '2030-12-02T08:00:00.000Z');
  await mergeActivity(e.LOGINS, 'a@school.md', cleanBatch({ book: 'english-8', id: 'r1', ex: { 'u1l1-ex2': { o: 1, c: 1, b: 5, t: 5 } } }));
  await touchOnline(e.LOGINS, 'a@school.md');
  await through(e, action({ action: 'block', email: 'b@school.md' }, cookie), adminAction);

  const res = await through(e, new Request(`${HOST}/api/admin/data`, { headers: { Cookie: cookie } }), adminData);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  const out = await res.json();
  assert.equal(out.me, BOSS);
  assert.equal(out.cursor, null);
  assert.deepEqual(out.online, ['a@school.md']);
  assert.deepEqual(Object.keys(out.blocked), ['b@school.md']);
  assert.deepEqual(out.teachers.map((t) => t.email), ['a@school.md', 'b@school.md']);
  const a = out.teachers[0];
  assert.equal(a.locality, 'Congaz');
  assert.equal(a.geo, 'Comrat, Găgăuzia, MD');
  assert.equal(a.act.books['english-8'].ex['u1l1-ex2'].b, 5);
  assert.equal(out.teachers[1].act, null);
});

test('/api/admin/data pages through many teachers, 20 at a time', async () => {
  const e = env();
  const { cookie } = await signIn(e);
  for (let i = 0; i < 45; i++) await recordLogin(e.LOGINS, `t${String(i).padStart(2, '0')}@school.md`, '2030-12-01T08:00:00.000Z');
  const seen = [];
  let cursor = '';
  let pages = 0;
  do {
    const res = await through(e, new Request(`${HOST}/api/admin/data${cursor ? `?cursor=${cursor}` : ''}`, { headers: { Cookie: cookie } }), adminData);
    const out = await res.json();
    assert.ok(out.teachers.length <= TEACHERS_PAGE);
    assert.equal('online' in out, pages === 0, 'the lists of online and blocked teachers come with the first page only');
    seen.push(...out.teachers.map((t) => t.email));
    cursor = out.cursor;
    pages++;
  } while (cursor);
  assert.equal(pages, 3);
  assert.equal(new Set(seen).size, 45);
});

test('deleting a teacher forgets the sign-in record and the usage, and the public counter is counted again', async () => {
  const e = env();
  const { cookie } = await signIn(e);
  await recordLogin(e.LOGINS, 'old@school.md', '2030-12-01T08:00:00.000Z');
  await mergeActivity(e.LOGINS, 'old@school.md', cleanBatch({ book: 'english-8', id: 'r1', ex: { x: { o: 1 } } }));
  await touchOnline(e.LOGINS, 'old@school.md');
  await e.LOGINS.put('st:used', JSON.stringify({ n: 1, at: Math.floor(Date.now() / 1000) }));
  const res = await through(e, action({ action: 'delete', email: 'old@school.md' }, cookie), adminAction);
  assert.deepEqual(await res.json(), { ok: true });
  for (const key of ['u:old@school.md', 'act:old@school.md', 'st:used']) assert.equal(await e.LOGINS.get(key), null, key);
  assert.equal(await onlineCount(e.LOGINS), 0);
});
