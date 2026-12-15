// POST /api/login  (form: email, code)
//   ok          -> 302 /library + session cookie, login recorded in KV
//   bad e-mail  -> 302 /?err=email
//   wrong code  -> 302 /?err=code  (+1 failed attempt for this IP)
//   too many    -> 302 /?err=rate  (10 failures per IP per 15 minutes; checked before the code)
//   shut out    -> 302 /?err=blocked  (the administrator has closed this e-mail's access)
import { codeHash, codesEqual, signSession, sessionCookie } from '../_lib/session.js';
import { normalizeEmail, validEmail, recordLogin, rateCheck, rateFail, touchOnline, isBlocked, geoOf } from '../_lib/kv.js';

/**
 * KV is best effort here: on the free plan it allows only 1,000 writes a day, and a stranger
 * typing wrong codes could use them up. A KV error must not lock every teacher out, so it is
 * logged and the login goes on (the rate limit and the login log are skipped for that request).
 */
async function bestEffort(what, fn, fallback) {
  try { return await fn(); } catch (err) { console.error(`login: ${what} failed: ${err && err.message}`); return fallback; }
}

function go(location, cookie) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store' });
  if (cookie) headers.set('Set-Cookie', cookie);
  return new Response(null, { status: 302, headers });
}

export async function onRequestPost({ request, env }) {
  if (!env.ACCESS_CODE || !env.SESSION_SECRET || !env.LOGINS) {
    return new Response('The library is not configured yet (ACCESS_CODE / SESSION_SECRET / LOGINS).', { status: 500 });
  }
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

  let form;
  try { form = await request.formData(); } catch { return go('/?err=email'); }
  const email = normalizeEmail(form.get('email'));
  const code = String(form.get('code') ?? '').slice(0, 200);

  if ((await bestEffort('rate check', () => rateCheck(env.LOGINS, ip), { blocked: false })).blocked) return go('/?err=rate');
  if (!validEmail(email)) return go('/?err=email');
  if (!(await codesEqual(code, env.ACCESS_CODE))) {
    await bestEffort('rate fail', () => rateFail(env.LOGINS, ip));
    return go('/?err=code');
  }

  if (await bestEffort('block check', () => isBlocked(env.LOGINS, email), false)) return go('/?err=blocked');

  const now = Date.now();
  await bestEffort('login log', () => recordLogin(env.LOGINS, email, new Date(now).toISOString(), geoOf(request)));
  await bestEffort('online mark', () => touchOnline(env.LOGINS, email, now));
  const token = await signSession({ e: email, iat: Math.floor(now / 1000), c: await codeHash(env.ACCESS_CODE) }, env.SESSION_SECRET);
  return go('/library', sessionCookie(token, request));
}

export function onRequestGet() {
  return go('/');
}
