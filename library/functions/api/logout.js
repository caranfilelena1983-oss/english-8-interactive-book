// /api/logout (GET or POST): forget this device and go back to the login page.
import { clearedCookie } from '../_lib/session.js';

export function onRequest({ request }) {
  return new Response(null, {
    status: 302,
    headers: { Location: '/', 'Set-Cookie': clearedCookie(request), 'Cache-Control': 'no-store' },
  });
}
