// POST /api/admin/action  (administrator only)   JSON body, same origin only
//   {"action": "block" | "unblock", "email"}   close / reopen a teacher's access
//   {"action": "delete", "email"}              forget a teacher (sign-in record and usage)
//   {"action": "password", "current", "next"}  change the administrator's password
// -> {"ok": true, ...} or {"error": "..."} with 4xx/5xx.
import { signSession, adminCookie } from '../../_lib/session.js';
import { normalizeEmail, validEmail, setBlocked, deleteTeacher, rateCheck, rateFail } from '../../_lib/kv.js';
import { json, sameOrigin, isAdminEmail, passwordOk, passwordProblem, setPassword } from '../../_lib/admin.js';

export async function onRequestPost({ request, env, data }) {
  if (!sameOrigin(request)) return json({ error: 'origin' }, 403);
  let body;
  try { body = JSON.parse((await request.text()).slice(0, 4096)); } catch { return json({ error: 'bad' }, 400); }
  if (!body || typeof body !== 'object') return json({ error: 'bad' }, 400);
  const kv = env.LOGINS;
  const now = new Date().toISOString();

  try {
    if (body.action === 'block' || body.action === 'unblock' || body.action === 'delete') {
      const email = normalizeEmail(body.email);
      if (!validEmail(email)) return json({ error: 'email' }, 400);
      if (body.action === 'block' && isAdminEmail(env, email)) return json({ error: 'self' }, 400);
      if (body.action === 'delete') { await deleteTeacher(kv, email); return json({ ok: true }); }
      return json({ ok: true, blocked: await setBlocked(kv, email, body.action === 'block', now) });
    }

    if (body.action === 'password') {
      const ip = `adm:${request.headers.get('CF-Connecting-IP') || 'unknown'}`;
      if ((await rateCheck(kv, ip)).blocked) return json({ error: 'rate' }, 429);
      if (!(await passwordOk(env, body.current))) {
        await rateFail(kv, ip);
        return json({ error: 'current' }, 400);
      }
      const problem = passwordProblem(body.next);
      if (problem) return json({ error: problem }, 400);
      const id = await setPassword(env, String(body.next), now);
      // the old cookie died with the old password: this device gets a fresh one
      const token = await signSession({ e: data.admin.e, iat: Math.floor(Date.now() / 1000), c: id, r: 'admin' }, env.SESSION_SECRET);
      return json({ ok: true }, 200, { 'Set-Cookie': adminCookie(token, request) });
    }
  } catch (err) {
    console.error(`admin action failed: ${err && err.message}`);
    return json({ error: 'unavailable' }, 503);
  }
  return json({ error: 'action' }, 400);
}
