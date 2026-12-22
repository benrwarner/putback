/** What a signed-in browser can do with its account. A token can't reach any of this, so it can't make more tokens. */
import { accountFrom, createToken, noCookie, revokeToken, signOut, signOutEverywhere, tokens, type Account } from '../../billing/src/auth';
import { line } from '../../billing/src/pages';
import { ENTITLED as PAYING, store } from '../../billing/src/store';
import type { Env } from './env';
import { fail } from './http';

/** The person signed in to this browser. 'elsewhere' is another website trying to act with their cookie. */
export async function browserSession(req: Request, env: Env): Promise<Account | null | 'elsewhere'> {
  const who = await accountFrom(env.DB, req);
  if (!who) return null;
  // The cookie rides along on requests other pages make, so anything that changes something, and the live
  // connection, must say it comes from this address. Plain reads are safe: another site can't see the answer.
  const reads = (req.method === 'GET' || req.method === 'HEAD') && !req.headers.has('upgrade');
  return reads || req.headers.get('origin') === new URL(req.url).origin ? who : 'elsewhere';
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });

export async function account(req: Request, env: Env, who: Account): Promise<Response> {
  const path = new URL(req.url).pathname.slice('/api/v1/account'.length);
  const route = `${req.method} ${path}`;
  const body = async () => ((await req.json().catch(() => null)) ?? {}) as { name?: unknown; everywhere?: unknown };

  if (route === 'GET ') {
    const subs = await store(env.DB).subscriptions(who.id);
    const paying = subs.find((s) => PAYING.includes(s.status));
    return json({
      email: who.email,
      entitled: !!paying,
      plan: paying ?? subs[0] ? line((paying ?? subs[0])!) : 'No active plan.',
      billing: !!who.customer_id,
      connections: (await tokens(env.DB, who.id)).map((t) => ({ id: t.id, name: t.name, app: !!t.client_id, createdAt: t.created_at, lastUsedAt: t.last_used_at })),
    });
  }
  if (route === 'POST /tokens') {
    const { name } = await body();
    const token = await createToken(env.DB, who.id, (typeof name === 'string' && name.trim().slice(0, 60)) || 'Unnamed');
    return token ? json({ token }, 201) : fail(409, 'conflict', 'You have the most tokens allowed. Disconnect one first.');
  }
  if (req.method === 'DELETE' && path.startsWith('/tokens/')) {
    await revokeToken(env.DB, who.id, path.slice('/tokens/'.length));
    return new Response(null, { status: 204 });
  }
  if (route === 'POST /signout') {
    if ((await body()).everywhere === true) await signOutEverywhere(env.DB, who.id);
    else await signOut(env.DB, req);
    return json({ ok: true }, 200, { 'set-cookie': noCookie() });
  }
  return fail(404, 'not_found', 'There is nothing here.');
}
