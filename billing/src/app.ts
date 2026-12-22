import Stripe from 'stripe';
import { startCheckout } from './checkout';
import { closed, isPlan, PLANS, type Env, type Plan } from './config';
import { accountBody, page, plansBody } from './pages';
import { accountFrom, cookieFor } from './session';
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

  if (!env.STRIPE_SECRET_KEY || !env.SESSION_SECRET) return page('Coming soon', '<p>Cloud plans are not open yet.</p>', 503);
  const api = stripe ?? client(env);
  const db = store(env.DB);
  const account = await accountFrom(env.SESSION_SECRET, req);

  if (req.method === 'POST' && req.headers.get('origin') !== url.origin) return new Response('wrong origin', { status: 403 });

  if (route === 'GET /account') {
    const row = account ? await db.account(account) : null;
    return page('Your subscriptions', accountBody(account ? await db.subscriptions(account) : [], !!row?.customer_id, env.PORTAL_LOGIN_URL));
  }

  if (route === 'POST /portal') {
    const customer = account ? (await db.account(account))?.customer_id : null;
    if (!customer) return see(env.PORTAL_LOGIN_URL || `${url.origin}/account`);
    const session = await api.billingPortal.sessions.create({ customer, return_url: `${url.origin}/account`, ...(env.PORTAL_CONFIG_ID ? { configuration: env.PORTAL_CONFIG_ID } : {}) });
    return see(session.url);
  }

  if (route === 'GET /welcome') {
    const id = url.searchParams.get('session_id') ?? '';
    const session = account && /^cs_\w+$/.test(id) ? await api.checkout.sessions.retrieve(id).catch(() => null) : null;
    // The id in the address is not proof: the cookie must own the session
    if (!session || session.client_reference_id !== account) return page('Not found', '<p><a href="/account">Your subscriptions</a></p>', 404);
    const subscription = idOf(session.subscription);
    if (session.status !== 'complete' || !subscription) return page('Not finished yet', '<p>Stripe has not confirmed this checkout. <a href="/account">Your subscriptions</a></p>');
    await env.DB.batch([...(await syncSubscription(api, db, subscription)), db.closeSession(session.id)]);
    return see(`${url.origin}/account`);
  }

  if (closed(env)) return page('Coming soon', '<p>Cloud plans are not open yet.</p><p><a href="/account">Your subscriptions</a></p>', 503);

  if (route === 'GET /') return page('Cloud plans', plansBody(await prices(env, api)));

  if (route === 'POST /checkout') {
    const plan = (await req.formData().catch(() => null))?.get('plan');
    if (!isPlan(plan)) return new Response('unknown plan', { status: 400 });
    const id = account ?? crypto.randomUUID();
    const cookie = await cookieFor(env.SESSION_SECRET, id);
    // The cookie goes out before the first charge, so a retry after an error finds the same checkout
    try {
      return see(await startCheckout(env, api, id, plan, url.origin), cookie);
    } catch (e) {
      console.error('checkout failed', e instanceof Error ? e.message : e);
      return page('Could not open checkout', '<p>Nothing was charged. <a href="/">Try again</a></p>', 502, { 'set-cookie': cookie });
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
  return { storage: await show('storage'), mcp: await show('mcp') };
}
