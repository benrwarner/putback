import type Stripe from 'stripe';
import { isPlan } from './config';
import type { Store } from './store';

/** Reads the subscription from Stripe now and returns the writes that record it. Never trusts an event's copy. */
export async function syncSubscription(stripe: Stripe, db: Store, id: string): Promise<D1PreparedStatement[]> {
  const readAt = Date.now();
  const sub = await stripe.subscriptions.retrieve(id);
  const { app, account: accountId, plan } = sub.metadata;
  if (app !== 'putback') return []; // something else sold on the same Stripe account

  const account = accountId ? await db.account(accountId) : null;
  if (!account && accountId && (await db.deleted(accountId))) return [];
  // Thrown, so Stripe sends the event again
  if (!account) throw new Error(`subscription ${id} names an account that is not saved`);

  const customer = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  const item = sub.items.data[0];
  if (!isPlan(plan) || sub.items.data.length !== 1 || item?.price.metadata.putback_plan !== plan || (account.customer_id && account.customer_id !== customer)) {
    console.error(`rejected subscription ${id}: its plan, price or customer does not match what we saved`);
    return [];
  }
  return [
    db.setCustomer(account.id, customer),
    db.saveSubscription({
      id: sub.id, account_id: account.id, plan, status: sub.status,
      period_end: item.current_period_end ?? null,
      ends_at: sub.cancel_at ?? (sub.cancel_at_period_end ? item.current_period_end : null),
      synced_at: readAt,
    }),
  ];
}

export const idOf = (v: string | { id: string } | null | undefined) => (typeof v === 'string' ? v : v?.id ?? null);
