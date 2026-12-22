import Stripe from 'stripe';
import type { Env } from './config';
import { store } from './store';
import { idOf, syncSubscription } from './sync';

export async function webhook(req: Request, env: Env, stripe: Stripe): Promise<Response> {
  if (!env.STRIPE_WEBHOOK_SECRET) return new Response('webhook not set up', { status: 503 });
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(await req.text(), req.headers.get('stripe-signature') ?? '', env.STRIPE_WEBHOOK_SECRET, undefined, Stripe.createSubtleCryptoProvider());
  } catch {
    return new Response('bad signature', { status: 400 });
  }
  const db = store(env.DB);
  if (await db.seen(event.id)) return new Response('already handled');

  const writes: D1PreparedStatement[] = [];
  let subscription: string | null = null;
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
    case 'checkout.session.async_payment_failed':
      subscription = idOf(event.data.object.subscription);
      writes.push(db.closeSession(event.data.object.id));
      break;
    case 'checkout.session.expired':
      writes.push(db.closeSession(event.data.object.id));
      break;
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      subscription = event.data.object.id;
      break;
    case 'invoice.paid':
    case 'invoice.payment_failed':
      subscription = idOf(event.data.object.parent?.subscription_details?.subscription);
      break;
    default:
      return new Response('ignored');
  }
  if (subscription) writes.push(...(await syncSubscription(stripe, db, subscription)));
  // One batch is one transaction: the event counts as handled only if its writes land
  await env.DB.batch([...writes, db.markSeen(event.id)]);
  return new Response('ok');
}
