// GET /api/admin/data[?cursor=...]  (administrator only: the middleware has checked the cookie)
// The panel's data, a page of teachers at a time:
//   { "teachers": [{ email, first, last, count, district, locality, name, geo, act }], "cursor" }
// and, on the first page, also { "now", "me", "online": [e-mails], "blocked": {e-mail: since} }.
// "act" is the teacher's usage record (see _lib/kv.js mergeActivity), or null.
import { teachersPage, blockedMap, ONLINE_WINDOW } from '../../_lib/kv.js';
import { json } from '../../_lib/admin.js';

export async function onRequestGet({ request, env, data }) {
  const cursor = new URL(request.url).searchParams.get('cursor') || '';
  try {
    const out = await teachersPage(env.LOGINS, cursor);
    if (!cursor) {
      const now = Date.now();
      const seen = (await env.LOGINS.get('st:online', 'json')) || {};
      out.now = new Date(now).toISOString();
      out.me = data.admin.e;
      out.online = Object.keys(seen).filter((e) => Math.floor(now / 1000) - Number(seen[e]) < ONLINE_WINDOW);
      out.blocked = await blockedMap(env.LOGINS);
    }
    return json(out);
  } catch (err) {
    console.error(`admin data failed: ${err && err.message}`);
    return json({ error: 'unavailable' }, 503);
  }
}
