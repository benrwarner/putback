import type Stripe from 'stripe';
import { PLANS, type Env, type Plan } from './config';
import { ENDED, store, type Checkout, type Store } from './store';
import { idOf, syncSubscription } from './sync';

/** Where to send the browser next when someone asks to subscribe. */
export async function startCheckout(env: Env, stripe: Stripe, account: string, plan: Plan, origin: string): Promise<string> {
  const db = store(env.DB);
  await db.addAccount(account);

  // Settle every unfinished checkout first. Another plan's open page is expired so one person can't end up as two customers.
  for (const c of await db.openCheckouts(account)) {
    const next = await settle(env, stripe, db, c, c.plan === plan);
    if (next) return next;
  }
  if ((await db.subscriptions(account)).some((s) => s.plan === plan && !ENDED.includes(s.status))) return `${origin}/account`;

  const customer = (await db.account(account))?.customer_id;
  const metadata = { app: 'putback', account, plan };
  const params: Stripe.Checkout.SessionCreateParams = {
    mode: 'subscription',
    ui_mode: 'hosted_page',
    origin_context: 'web',
    integration_identifier: 'hosted_web_0001',
    line_items: [{ price: env[PLANS[plan].price]!, quantity: 1 }],
    client_reference_id: account,
    metadata,
    subscription_data: { metadata, billing_mode: { type: 'flexible' } },
    success_url: `${origin}/welcome?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/`,
    ...(customer ? { customer } : {}),
  };
  await db.addCheckout(crypto.randomUUID(), account, plan, JSON.stringify(params));
  // Read back: a double click may have saved its row first, and both must send the same request
  const saved = (await db.openCheckouts(account)).find((c) => c.plan === plan)!;
  return (await create(stripe, db, saved)).url!;
}

async function create(stripe: Stripe, db: Store, c: Checkout) {
  const session = await stripe.checkout.sessions.create(JSON.parse(c.params), { idempotencyKey: `checkout-${c.id}` }).catch(async (e) => {
    // Stripe refused the request itself, so resending it would fail the same way all day
    if (e?.type === 'StripeInvalidRequestError') await db.closeCheckout(c.id).run();
    throw e;
  });
  await db.setSession(c.id, session.id);
  return session;
}

/** Returns a URL if this checkout is where the browser should go; otherwise leaves it closed. */
async function settle(env: Env, stripe: Stripe, db: Store, c: Checkout, resume: boolean): Promise<string | null> {
  // Stripe forgets idempotency keys after a day, and an unused session expires in the same time
  if (!c.session_id && Date.now() - c.created_at > 23 * 3600_000) { await db.closeCheckout(c.id).run(); return null; }
  let session = c.session_id ? await stripe.checkout.sessions.retrieve(c.session_id) : await create(stripe, db, c);
  if (session.status === 'open') {
    if (resume) {
      // Resend what was saved only if the price is still the one on sale
      if (JSON.parse(c.params).line_items[0].price === env[PLANS[c.plan].price]) return session.url!;
    }
    session = await stripe.checkout.sessions.expire(session.id);
  }
  const subscription = idOf(session.subscription);
  const writes = subscription ? await syncSubscription(stripe, db, subscription) : [];
  await env.DB.batch([...writes, db.closeCheckout(c.id)]);
  return null;
}
