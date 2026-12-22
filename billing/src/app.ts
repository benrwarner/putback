import Stripe from 'stripe';
import { accountFrom, authenticate, cleanEmail, createLink, createToken, dropLink, LINK_MINUTES, noCookie, peekLink, revokeToken, signOut, signOutEverywhere, tokens, useLink } from './auth';
import { startCheckout } from './checkout';
import { authorize, metadata, register, returnTo, token as oauthToken } from './oauth';
import { canSignIn, closed, isPlan, PLANS, type Env, type Plan } from './config';
import { accountBody, confirmBody, page, plansBody, signInBody, tokenBody } from './pages';
import { store } from './store';
import { idOf, syncSubscription } from './sync';
import { webhook } from './webhook';

export const client = (env: Env) => new Stripe(env.STRIPE_SECRET_KEY!, { httpClient: Stripe.createFetchHttpClient() });

const see = (url: string, cookie?: string) => new Response(null, { status: 303, headers: { location: url, ...(cookie ? { 'set-cookie': cookie } : {}) } });

export async function handle(req: Request, env: Env, stripe?: Stripe): Promise<Response> {
  const url = new URL(req.url);
  const route = `${req.method} ${url.pathname}`;

  // Stays on even when checkout is closed: people already subscribed still renew and cancel
  if (route === 'POST /webhook') return env.STRIPE_SECRET_KEY ? webhook(req, env, stripe ?? client(env)) : new Response('not set up', { status: 503 });

  if (route === 'GET /api/me') {
    const who = await authenticate(env.DB, req);
    return Response.json(who ?? { error: 'unknown token' }, { status: who ? 200 : 401, headers: { 'cache-control': 'no-store' } });
  }

  // Apps call these from their own servers, so they come before the check on where a form was sent from. None reads a cookie.
  if (canSignIn(env)) {
    if (route === 'GET /.well-known/oauth-authorization-server') return metadata(url.origin);
    if (route === 'POST /oauth/register') return register(env, req);
    if (route === 'POST /oauth/token') return oauthToken(env, req);
    if (req.method === 'OPTIONS' && url.pathname.startsWith('/oauth/')) return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST' } });
  }

  if (req.method === 'POST' && req.headers.get('origin') !== url.origin) return new Response('wrong origin', { status: 403 });
  const form = async (name: string) => (await req.formData().catch(() => null))?.get(name);

  if (route === 'GET /signin') return canSignIn(env) ? page('Sign in', signInBody) : page('Coming soon', '<p>Accounts are not open yet.</p>', 503);

  if (route === 'POST /signin') {
    if (!canSignIn(env)) return page('Coming soon', '<p>Accounts are not open yet.</p>', 503);
    const email = cleanEmail(await form('email'));
    if (!email) return page('Sign in', `<p>That does not look like an email address.</p>${signInBody}`, 400);
    const token = await createLink(env.DB, email, req.headers.get('cf-connecting-ip') ?? '');
    if (!token) return page('Too many tries', '<p>Use the newest link in your email, or try again later.</p>', 429);
    try {
      await env.EMAIL!.send({
        from: env.EMAIL_FROM!,
        to: email,
        subject: 'Sign in to putback',
        text: `Open this link to sign in to putback:\n\n${url.origin}/signin/verify?token=${token}\n\nIt works once, for ${LINK_MINUTES} minutes. If you did not ask for it, ignore this email.`,
      });
    } catch (e) {
      console.error('sign-in email failed', e instanceof Error ? e.message : e);
      await dropLink(env.DB, token);
      return page('Could not send the email', '<p><a href="/signin">Try again</a></p>', 502);
    }
    return page('Check your email', `<p>A sign-in link is on its way. It works once, for ${LINK_MINUTES} minutes.</p>`);
  }

  if (url.pathname === '/signin/verify' && (req.method === 'GET' || req.method === 'POST')) {
    const token = req.method === 'GET' ? url.searchParams.get('token') : await form('token');
    if (typeof token === 'string' && req.method === 'GET') {
      const email = await peekLink(env.DB, token);
      if (email) return page('Sign in', confirmBody(email, token));
    } else if (typeof token === 'string') {
      const cookie = await useLink(env.DB, token);
      if (cookie) {
        await signOut(env.DB, req);
        const next = returnTo(req);
        const res = see(`${url.origin}${next?.path ?? '/account'}`, cookie);
        if (next) res.headers.append('set-cookie', next.clear);
        return res;
      }
    }
    return page('Link expired', '<p>It was already used or is too old. <a href="/signin">Get a new one</a></p>', 400);
  }

  const account = await accountFrom(env.DB, req);
  const signIn = () => see(`${url.origin}/signin`);
  const db = store(env.DB);

  if (url.pathname === '/oauth/authorize' && (req.method === 'GET' || req.method === 'POST') && canSignIn(env)) return authorize(env, req, account);

  if (route === 'GET /account') {
    if (!account) return signIn();
    return page('Your account', accountBody(account, await db.subscriptions(account.id), await tokens(env.DB, account.id), env.PORTAL_LOGIN_URL));
  }

  if (route === 'POST /signout' || route === 'POST /signout/everywhere') {
    if (route === 'POST /signout') await signOut(env.DB, req);
    else if (account) await signOutEverywhere(env.DB, account.id);
    return see(`${url.origin}/signin`, noCookie());
  }

  if (route === 'POST /tokens') {
    if (!account) return signIn();
    const name = String((await form('name')) ?? '').trim().slice(0, 60) || 'Unnamed';
    const token = await createToken(env.DB, account.id, name);
    return token
      ? page('Your new token', tokenBody(name, token))
      : page('Too many tokens', '<p>Revoke one first. <a href="/account">Your account</a></p>', 409);
  }

  if (route === 'POST /tokens/revoke') {
    if (!account) return signIn();
    await revokeToken(env.DB, account.id, String((await form('id')) ?? ''));
    return see(`${url.origin}/account`);
  }

  // Everything below talks to Stripe
  if (!env.STRIPE_SECRET_KEY) return page('Coming soon', '<p>Cloud plans are not open yet.</p>', 503);
  const api = stripe ?? client(env);

  if (route === 'POST /portal') {
    if (!account) return signIn();
    if (!account.customer_id) return see(`${url.origin}/account`);
    const session = await api.billingPortal.sessions.create({ customer: account.customer_id, return_url: `${url.origin}/account`, ...(env.PORTAL_CONFIG_ID ? { configuration: env.PORTAL_CONFIG_ID } : {}) });
    return see(session.url);
  }

  if (route === 'GET /welcome') {
    if (!account) return signIn();
    const id = url.searchParams.get('session_id') ?? '';
    const session = /^cs_\w+$/.test(id) ? await api.checkout.sessions.retrieve(id).catch(() => null) : null;
    // The id in the address is not proof: the signed-in account must own the session
    if (!session || session.client_reference_id !== account.id) return page('Not found', '<p><a href="/account">Your account</a></p>', 404);
    const subscription = idOf(session.subscription);
    if (session.status !== 'complete' || !subscription) return page('Not finished yet', '<p>Stripe has not confirmed this checkout. <a href="/account">Your account</a></p>');
    await env.DB.batch([...(await syncSubscription(api, db, subscription)), db.closeSession(session.id)]);
    return see(`${url.origin}/account`);
  }

  if (closed(env)) return page('Coming soon', '<p>Cloud plans are not open yet.</p><p><a href="/account">Your account</a></p>', 503);

  if (route === 'GET /') return page('Cloud plans', plansBody(await prices(env, api)));

  if (route === 'POST /checkout') {
    const plan = await form('plan');
    if (!isPlan(plan)) return new Response('unknown plan', { status: 400 });
    if (!account) return signIn();
    try {
      return see(await startCheckout(env, api, account, plan, url.origin));
    } catch (e) {
      console.error('checkout failed', e instanceof Error ? e.message : e);
      return page('Could not open checkout', '<p>Nothing was charged. <a href="/">Try again</a></p>', 502);
    }
  }
  return page('Not found', '<p><a href="/">Plans</a></p>', 404);
}

async function prices(env: Env, stripe: Stripe) {
  const show = async (plan: Plan) => {
    const p = await stripe.prices.retrieve(env[PLANS[plan].price]!);
    const amount = new Intl.NumberFormat('en-US', { style: 'currency', currency: p.currency }).format((p.unit_amount ?? 0) / 100);
    return `${amount} a ${p.recurring?.interval ?? 'month'}`;
  };
  return { cloud: await show('cloud') };
}
