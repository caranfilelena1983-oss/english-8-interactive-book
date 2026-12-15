// Guard for the whole site (runs before every static file and function).
// Default deny: only the login page, its assets, the login/logout endpoints, the two public
// counters (/api/stats: numbers only) and the administrator's sign-in page are public;
// everything else (/library, /books/**, /api/track, unknown paths) needs a valid session cookie
// signed under the current ACCESS_CODE.
// The administrator's area (/api/admin/**, /admin-data/**) needs the administrator's own cookie
// instead; a teacher session does not open it. The page /admin itself holds no data: it shows
// the sign-in form until /api/admin/data answers.
import { getSession } from './_lib/session.js';
import { getAdmin } from './_lib/admin.js';

const PUBLIC = [/^\/$/, /^\/index(\.html)?$/, /^\/assets\/.+/, /^\/api\/login$/, /^\/api\/logout$/, /^\/api\/stats$/,
  /^\/admin(\.html)?$/, /^\/api\/admin\/login$/, /^\/api\/admin\/logout$/];
const ADMIN_AREA = [/^\/api\/admin\//, /^\/admin-data\//];

/**
 * Canonical form of a request path for the guard decision: percent-decoded, lower-case,
 * single slashes. null when it cannot be decoded or still contains dot segments
 * (e.g. "/assets/..%2fbooks/..."), so such paths are always guarded.
 */
export function canonicalPath(pathname) {
  let p;
  try { p = decodeURIComponent(pathname); } catch { return null; }
  p = p.toLowerCase().replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  if (/(^|\/)\.{1,2}(\/|$)/.test(p) || p.includes('\0')) return null;
  if (p.includes('%')) return null; // still encoded after one decode ("%252e%252e"): always guarded
  return p;
}

export function isPublic(p) {
  return p !== null && PUBLIC.some((re) => re.test(p));
}

export function isAdminArea(p) {
  return p !== null && ADMIN_AREA.some((re) => re.test(p));
}

/** Pages get a redirect to the login page; files and API calls get a plain 403. */
function isPage(p) {
  if (p === null || p.startsWith('/api/')) return false;
  if (p.endsWith('/') || p.endsWith('.html')) return true;
  return !p.slice(p.lastIndexOf('/') + 1).includes('.');
}

/**
 * Browser-cache policy of a guarded response. Always "private" (never stored by shared caches).
 * Every request -- a 304 revalidation too -- is one Functions invocation (100,000/day on the free
 * plan), so files that cannot go stale are kept in the browser: ?v=<hash> stamped js/css for a
 * year, page images and audio for a day. HTML and unstamped data revalidate each time. A
 * no-store set by a function (admin page, CSV) is kept.
 */
export function guardedCacheControl(url, res) {
  const own = res.headers.get('Cache-Control') || '';
  if (/no-store/i.test(own)) return own;
  const type = (res.headers.get('Content-Type') || '').toLowerCase();
  if (res.status !== 200 && res.status !== 206 && res.status !== 304) return 'private, no-cache';
  if (type.startsWith('text/html')) return 'private, no-cache';
  if (url.searchParams.has('v')) return 'private, max-age=31536000, immutable';
  if (type.startsWith('image/') || type.startsWith('audio/')) return 'private, max-age=86400';
  return 'private, no-cache';
}

function withHeaders(res, guarded, url) {
  const out = new Response(res.body, res);
  out.headers.set('X-Content-Type-Options', 'nosniff');
  out.headers.set('Referrer-Policy', 'same-origin');
  out.headers.set('X-Frame-Options', 'SAMEORIGIN');
  if (guarded) out.headers.set('Cache-Control', guardedCacheControl(url, res));
  return out;
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  const p = canonicalPath(url.pathname);

  if (isPublic(p)) {
    if ((p === '/' || p.startsWith('/index')) && (request.method === 'GET' || request.method === 'HEAD')
        && await getSession(request, env)) {
      return new Response(null, { status: 302, headers: { Location: '/library', 'Cache-Control': 'no-store' } });
    }
    return withHeaders(await next(), false, url);
  }

  if (isAdminArea(p)) {
    const admin = await getAdmin(request, env);
    if (!admin) {
      return new Response('{"error":"auth"}', {
        status: 401,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
    context.data.admin = admin;
    const out = withHeaders(await next(), false, url);
    out.headers.set('Cache-Control', 'no-store');   // nothing of the panel's data is kept by a browser
    out.headers.set('X-Robots-Tag', 'noindex');
    return out;
  }

  const session = await getSession(request, env);
  if (!session) {
    if (isPage(p)) {
      return new Response(null, { status: 302, headers: { Location: '/', 'Cache-Control': 'no-store' } });
    }
    return new Response('Please sign in first · Сначала войдите · Mai întâi autentificați-vă\n', {
      status: 403,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  context.data.session = session;
  return withHeaders(await next(), true, url);
}
