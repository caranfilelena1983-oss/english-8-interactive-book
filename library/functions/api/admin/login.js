// POST /api/admin/login  (form: email, password) -- the administrator's sign-in (page /admin)
//   ok                       -> 302 /admin + the eb_admin cookie
//   wrong e-mail or password -> 302 /admin?err=pass  (+1 failed attempt for this IP; the answer
//                               does not say which of the two was wrong)
//   too many                 -> 302 /admin?err=rate  (10 failures per IP per 15 minutes)
//   not set up / KV down     -> 302 /admin?err=off | /admin?err=later
import { signSession, adminCookie } from '../../_lib/session.js';
import { normalizeEmail, rateCheck, rateFail } from '../../_lib/kv.js';
import { adminEmails, isAdminEmail, passwordOk, passwordId } from '../../_lib/admin.js';

function go(location, cookie) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store' });
  if (cookie) headers.set('Set-Cookie', cookie);
  return new Response(null, { status: 302, headers });
}

export async function onRequestPost({ request, env }) {
  if (!env.SESSION_SECRET || !env.LOGINS || !adminEmails(env).length) return go('/admin?err=off');
  const ip = `adm:${request.headers.get('CF-Connecting-IP') || 'unknown'}`;

  let form;
  try { form = await request.formData(); } catch { return go('/admin?err=pass'); }
  const email = normalizeEmail(form.get('email'));
  const password = String(form.get('password') ?? '');

  // Unlike the teachers' sign-in this one fails closed: without KV there is no rate limit and
  // no way to read a password set in the panel.
  try {
    if ((await rateCheck(env.LOGINS, ip)).blocked) return go('/admin?err=rate');
    const id = await passwordId(env);
    if (!id) return go('/admin?err=off');
    const ok = (await passwordOk(env, password)) && isAdminEmail(env, email);
    if (!ok) {
      await rateFail(env.LOGINS, ip);
      return go('/admin?err=pass');
    }
    const token = await signSession({ e: email, iat: Math.floor(Date.now() / 1000), c: id, r: 'admin' }, env.SESSION_SECRET);
    return go('/admin', adminCookie(token, request));
  } catch (err) {
    console.error(`admin login failed: ${err && err.message}`);
    return go('/admin?err=later');
  }
}

export function onRequestGet() {
  return go('/admin');
}
