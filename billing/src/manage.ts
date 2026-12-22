/** Changing an account's email address and deleting an account. Both are confirmed by an emailed link. */
import type Stripe from 'stripe';
import type { Account } from './auth';
import type { Env } from './config';
import { ENDED, store } from './store';
import { idOf } from './sync';

/**
 * Stops everything Stripe could still charge for. Reads Stripe as well as our rows, in case a webhook is late.
 * Invoices and the customer record stay in Stripe as the record of what was paid.
 */
async function endBilling(env: Env, stripe: Stripe, account: Account) {
  const db = store(env.DB);
  const ids = new Set((await db.subscriptions(account.id)).filter((s) => !ENDED.includes(s.status)).map((s) => s.id));
  for (const paid of await expireCheckouts(env, stripe, account.id)) ids.add(paid);
  if (account.customer_id) {
    for await (const s of stripe.subscriptions.list({ customer: account.customer_id, status: 'all', limit: 100 })) {
      if (s.metadata.account === account.id) ids.add(s.id);
    }
  }
  for (const id of ids) {
    const sub = await stripe.subscriptions.retrieve(id);
    if (!ENDED.includes(sub.status)) await stripe.subscriptions.cancel(id);
  }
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
  if (stripe) await endBilling(env, stripe, account);
  else if (account.customer_id) throw new Error('cannot delete a billed account without a Stripe key');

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
