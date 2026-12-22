/** The front door: finds out who is asking, then hands the request to that customer's own inventory. */
import { authenticate } from '../../billing/src/auth';
import { ACCOUNT, ENTITLED, type Env } from './env';

export { Inventory } from './inventory';
export { Purge } from './purge';

const fail = (status: number, code: string, message: string, headers?: Record<string, string>) => Response.json({ error: { code, message } }, { status, headers });

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname, origin } = new URL(req.url);
    // How an app such as claude.ai finds out where to send the person to sign in
    const about = '/.well-known/oauth-protected-resource';
    if (env.AUTH_URL && (pathname === about || pathname === `${about}/mcp`)) return Response.json({ resource: `${origin}/mcp`, authorization_servers: [env.AUTH_URL], bearer_methods_supported: ['header'] }, { headers: { 'access-control-allow-origin': '*' } });
    if (pathname === '/healthz') return Response.json({ ok: true });
    if (pathname !== '/mcp' && !pathname.startsWith('/api/v1/')) return fail(404, 'not_found', 'There is nothing here.');
    try {
      const who = await authenticate(env.DB, req);
      if (!who) return fail(401, 'unauthorized', 'Send an access token from your putback account as "Authorization: Bearer <token>".', { 'www-authenticate': env.AUTH_URL ? `Bearer resource_metadata="${origin}${about}/mcp"` : 'Bearer' });
      if (env.LIMITER && !(await env.LIMITER.limit({ key: who.account })).success) return fail(429, 'unavailable', 'Too many requests. Wait a minute and try again.', { 'retry-after': '60' });

      const headers = new Headers(req.headers);
      headers.delete('authorization');
      headers.delete('cookie');
      headers.set(ACCOUNT, who.account);
      headers.set(ENTITLED, who.entitled ? '1' : '0');
      return await env.INVENTORY.get(env.INVENTORY.idFromName(who.account)).fetch(new Request(req, { headers }));
    } catch (e) {
      console.error(e instanceof Error ? e.message : e);
      return fail(500, 'internal', 'Something went wrong in putback cloud.');
    }
  },
} satisfies ExportedHandler<Env>;
