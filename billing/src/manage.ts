/** Changing an account's email address and deleting an account. Both are confirmed by an emailed link. */
import type Stripe from 'stripe';
import type { Account } from './auth';
import type { Env } from './config';
import { ENDED, store } from './store';
import { idOf } from './sync';

/** A first payment is refunded in full when the account is deleted this soon after it, as the refund terms say. */
export const REFUND_DAYS = 14;

const money = (amount: number, currency: string) => {
  const f = new Intl.NumberFormat('en-US', { style: 'currency', currency });
  return f.format(amount / 10 ** f.resolvedOptions().maximumFractionDigits!);
};

/** Refunds the first payment the account ever made, if it is recent. Returns what was refunded, to tell the person. */
async function refundFirstPayment(stripe: Stripe, account: string, customers: Iterable<string>, now: number): Promise<string | null> {
  let first: { id: string; paid: number } | null = null;
  for (const customer of customers) {
    for await (const i of stripe.invoices.list({ customer, status: 'paid', limit: 100 })) {
      const paid = i.status_transitions.paid_at;
      if (i.amount_paid > 0 && paid && i.parent?.subscription_details?.metadata?.account === account && (!first || paid < first.paid)) first = { id: i.id!, paid };
    }
  }
  if (!first || now - first.paid * 1000 > REFUND_DAYS * 24 * 3600_000) return null;

  let amount = 0, currency = '';
  for await (const { payment } of stripe.invoicePayments.list({ invoice: first.id, status: 'paid' })) {
    const intent = idOf(payment.payment_intent), charge = idOf(payment.charge);
    if (!intent && !charge) continue;
    try {
      const refund = await stripe.refunds.create(intent ? { payment_intent: intent } : { charge: charge! });
      amount += refund.amount;
      currency = refund.currency;
    } catch (e) {
      // Already given back, by support or by the seller of record, or being disputed: nothing more is owed here
      if (!['charge_already_refunded', 'charge_disputed'].includes((e as { code?: string }).code ?? '')) throw e;
    }
  }
  return amount ? money(amount, currency) : null;
}

/**
 * Stops everything Stripe could still charge for. Reads Stripe as well as our rows, in case a webhook is late.
 * Invoices and the customer record stay in Stripe as the record of what was paid.
 */
async function endBilling(env: Env, stripe: Stripe, account: Account, now: number) {
  const db = store(env.DB);
  const ids = new Set((await db.subscriptions(account.id)).filter((s) => !ENDED.includes(s.status)).map((s) => s.id));
  for (const paid of await expireCheckouts(env, stripe, account.id)) ids.add(paid);
  if (account.customer_id) {
    for await (const s of stripe.subscriptions.list({ customer: account.customer_id, status: 'all', limit: 100 })) {
      if (s.metadata.account === account.id) ids.add(s.id);
    }
  }
  const customers = new Set(account.customer_id ? [account.customer_id] : []);
  for (const id of ids) {
    const sub = await stripe.subscriptions.retrieve(id);
    customers.add(idOf(sub.customer)!);
    if (!ENDED.includes(sub.status)) await stripe.subscriptions.cancel(id);
  }
  return refundFirstPayment(stripe, account.id, customers, now);
}

/** Closes unpaid checkout pages, and returns the subscriptions of any that were paid after all. */
export async function expireCheckouts(env: Env, stripe: Stripe, account: string): Promise<string[]> {
  const db = store(env.DB);
  const paid: string[] = [];
  for (const c of await db.openCheckouts(account)) {
    let session = c.session_id ? await stripe.checkout.sessions.retrieve(c.session_id) : null;
    if (session?.status === 'open') session = await stripe.checkout.sessions.expire(session.id);
    const subscription = idOf(session?.subscription);
    if (subscription) paid.push(subscription);
    else await db.closeCheckout(c.id).run();
  }
  return paid;
}

/**
 * Billing first, so a failure never leaves a deleted account being charged. Then access, then the hosted data,
 * and the account row last: whatever fails, the person can sign in again and repeat it.
 */
export async function deleteAccount(env: Env, stripe: Stripe | null, account: Account, now = Date.now()) {
  const refunded = stripe ? await endBilling(env, stripe, account, now) : null;
  if (!stripe && account.customer_id) throw new Error('cannot delete a billed account without a Stripe key');

  const run = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values);
  const access = ['sessions', 'tokens', 'oauth_codes'].map((t) => run(`DELETE FROM ${t} WHERE account_id = ?`, account.id));
  await env.DB.batch(access);
  await env.CLOUD!.purge(account.id);
  await env.DB.batch([
    run('INSERT OR IGNORE INTO deleted_accounts (id, deleted_at) VALUES (?, ?)', account.id, now),
    ...access,
    run('DELETE FROM subscriptions WHERE account_id = ?', account.id),
    run('DELETE FROM checkouts WHERE account_id = ?', account.id),
    run('DELETE FROM login_links WHERE account_id = ? OR email = ?', account.id, account.email),
    run('DELETE FROM accounts WHERE id = ?', account.id),
  ]);
  return refunded;
}

/** False when another account already has the address. Signs out every other browser. */
export async function changeEmail(env: Env, account: Account, email: string, keepSession: string, now = Date.now()) {
  const { meta } = await env.DB.prepare('UPDATE OR IGNORE accounts SET email = ? WHERE id = ?').bind(email, account.id).run();
  if (!meta.changes) return false;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE account_id = ? AND hash != ?').bind(account.id, keepSession),
    // Links already sent to the old address must not make it a way back in, or a new account
    env.DB.prepare('UPDATE login_links SET used_at = ? WHERE used_at IS NULL AND (email = ? OR account_id = ?)').bind(now, account.email, account.id),
  ]);
  return true;
}
