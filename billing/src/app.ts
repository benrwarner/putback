import Stripe from 'stripe';
import { accountFrom, authenticate, cleanEmail, createLink, createToken, dropLink, LINK_MINUTES, noCookie, peekConfirmation, peekLink, revokeToken, sessionHash, signOut, signOutEverywhere, tokens, useConfirmation, useLink, type Confirms } from './auth';
import { changeEmail, deleteAccount, expireCheckouts } from './manage';
import { startCheckout } from './checkout';
import { authorize, metadata, register, returnTo, token as oauthToken } from './oauth';
import { canSignIn, closed, isPlan, PLANS, type Env, type Plan } from './config';
import { accountBody, confirmBody, confirmChangeBody, deleteBody, deletedBody, emailBody, page, plansBody, signInBody, tokenBody } from './pages';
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
  const back = '<p><a href="/account">Your account</a></p>';

  /** Emails a confirmation link. Returns the page to show if that was not possible. */
  async function sendConfirmation(to: string, confirms: Confirms, subject: string, what: string) {
    const token = await createLink(env.DB, to, req.headers.get('cf-connecting-ip') ?? '', Date.now(), confirms);
    if (!token) return page('Too many tries', `<p>Use the newest link in your email, or try again later.</p>${back}`, 429);
    try {
      await env.EMAIL!.send({
        from: env.EMAIL_FROM!,
        to,
        subject,
        text: `${what}\n\n${url.origin}/account/confirm?token=${token}\n\nOpen it in the browser you are signed in with. It works once, for ${LINK_MINUTES} minutes. If you did not ask for it, ignore this email.`,
      });
    } catch (e) {
      console.error('confirmation email failed', e instanceof Error ? e.message : e);
      await dropLink(env.DB, token);
      return page('Could not send the email', back, 502);
    }
    return null;
  }

  if (url.pathname === '/account/email' && (req.method === 'GET' || req.method === 'POST')) {
    if (!account) return signIn();
    if (!canSignIn(env)) return page('Coming soon', back, 503);
    if (req.method === 'GET') return page('Change email', emailBody(account.email));
    const email = cleanEmail(await form('email'));
    if (!email || email === account.email) return page('Change email', `<p>Enter a different email address.</p>${emailBody(account.email)}`, 400);
    const failed = await sendConfirmation(email, { purpose: 'email', account: account.id }, 'Confirm your new putback email', 'Open this link to use this address for your putback account:');
    return failed ?? page('Check your email', `<p>We sent a link to the new address. Nothing changes until you open it.</p>${back}`);
  }

  if (url.pathname === '/account/delete' && (req.method === 'GET' || req.method === 'POST')) {
    if (!account) return signIn();
    if (!canSignIn(env) || !env.CLOUD) return page('Not available', `<p>Accounts can't be deleted here yet.</p>${back}`, 503);
    if (req.method === 'GET') return page('Delete account', deleteBody(account.email));
    const failed = await sendConfirmation(account.email, { purpose: 'delete', account: account.id }, 'Confirm deleting your putback account', 'Open this link to delete your putback account:');
    return failed ?? page('Check your email', `<p>We sent you a link. Nothing is deleted until you open it and confirm.</p>${back}`);
  }

  if (url.pathname === '/account/confirm' && (req.method === 'GET' || req.method === 'POST')) {
    const token = String((req.method === 'GET' ? url.searchParams.get('token') : await form('token')) ?? '');
    if (!account) return page('Sign in first', '<p><a href="/signin">Sign in</a> to this account, then open the link again.</p>', 401);
    const expired = () => page('Link expired', `<p>It was already used, is too old, or belongs to another account.</p>${back}`, 400);
    if (req.method === 'GET') {
      const link = await peekConfirmation(env.DB, token, account.id);
      return link ? page(link.purpose === 'delete' ? 'Delete account' : 'Change email', confirmChangeBody(link.purpose, link.email, token)) : expired();
    }
    const link = await useConfirmation(env.DB, token, account.id);
    if (!link) return expired();
    const api = env.STRIPE_SECRET_KEY ? (stripe ?? client(env)) : null;
    if (link.purpose === 'email') {
      if (!(await changeEmail(env, account, link.email, await sessionHash(req)))) return page('Not changed', `<p>That address already has a putback account.</p>${back}`, 409);
      // The account has moved already; Stripe's copy of the address is only for its receipts
      if (api) {
        await (async () => {
          await expireCheckouts(env, api, account.id);
          if (account.customer_id) await api.customers.update(account.customer_id, { email: link.email });
        })().catch((e: unknown) => console.error('could not tell Stripe the new address', e instanceof Error ? e.message : e));
      }
      // Tell the old address, so a change its owner did not make does not go unnoticed
      await env.EMAIL?.send({ from: env.EMAIL_FROM!, to: account.email, subject: 'Your putback email was changed', text: `Your putback account now signs in with ${link.email}.` })
        .catch((e: unknown) => console.error('notice to the old address failed', e instanceof Error ? e.message : e));
      return page('Email changed', `<p>Sign in with the new address from now on.</p>${back}`);
    }
    if (!env.CLOUD) return page('Not available', `<p>Accounts can't be deleted here yet.</p>${back}`, 503);
    let refunded: string | null;
    try {
      refunded = await deleteAccount(env, api, account);
    } catch (e) {
      console.error('account deletion failed', e instanceof Error ? e.message : e);
      return page('Not finished', '<p>Something went wrong before everything was deleted. <a href="/signin">Sign in</a> and delete the account again.</p>', 502);
    }
    return page('Account deleted', deletedBody(refunded), 200, { 'set-cookie': noCookie() });
  }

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
