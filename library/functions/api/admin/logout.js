// /api/admin/logout (GET or POST): end the administrator's session on this device.
import { clearedAdminCookie } from '../../_lib/session.js';

export function onRequest({ request }) {
  return new Response(null, {
    status: 302,
    headers: { Location: '/admin', 'Set-Cookie': clearedAdminCookie(request), 'Cache-Control': 'no-store' },
  });
}
