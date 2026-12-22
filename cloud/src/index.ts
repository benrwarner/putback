/** The front door: finds out who is asking, then hands the request to that customer's own inventory. */
import { authenticate, entitled } from '../../billing/src/auth';
import { account, browserSession } from './account';
import { ACCOUNT, ENTITLED, type Env } from './env';
import { fail } from './http';
import { billingPage, isBillingPage, moved, webApp } from './web';

export { Inventory } from './inventory';
export { Purge } from './purge';

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname, origin } = new URL(req.url);
    // How an app such as claude.ai finds out where to send the person to sign in
    const about = '/.well-known/oauth-protected-resource';
    if (env.AUTH_URL && (pathname === about || pathname === `${about}/mcp`)) return Response.json({ resource: `${origin}/mcp`, authorization_servers: [env.AUTH_URL], bearer_methods_supported: ['header'] }, { headers: { 'access-control-allow-origin': '*' } });
    if (pathname === '/healthz') return Response.json({ ok: true });
    try {
      const elsewhere = moved(req, env);
      if (elsewhere) return elsewhere;
      if (isBillingPage(pathname)) return await billingPage(req, env);
      if (pathname !== '/mcp' && !pathname.startsWith('/api/v1/')) return await webApp(req, env);

      // Agents and a putback at home send a token; a browser has the cookie from signing in. Agents' tools take tokens only.
      let who: { account: string; entitled: boolean } | null = null;
      if (pathname === '/mcp' || req.headers.has('authorization')) who = await authenticate(env.DB, req);
      else {
        const session = await browserSession(req, env);
        if (session === 'elsewhere') return fail(403, 'unauthorized', 'That request came from another website.');
        if (pathname === '/api/v1/account' || pathname.startsWith('/api/v1/account/')) return session ? await account(req, env, session) : fail(401, 'unauthorized', 'Sign in first.');
        if (session) who = { account: session.id, entitled: await entitled(env.DB, session.id) };
        // The page asks this first, to learn that it should offer to sign in
        else if (pathname === '/api/v1/app') return Response.json({ name: 'putback', version: '', hosted: true, setupDone: true, authRequired: true, authed: false, publicUrl: '', features: {} }, { headers: { 'cache-control': 'no-store' } });
      }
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
