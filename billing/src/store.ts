import type { Plan } from './config';

export interface Checkout { id: string; account_id: string; plan: Plan; params: string; session_id: string | null; open: number; created_at: number }
export interface Subscription { id: string; account_id: string; plan: Plan; status: string; period_end: number | null; ends_at: number | null; synced_at: number }

/** Statuses Stripe never moves a subscription out of. */
export const ENDED = ['canceled', 'incomplete_expired'];
/** What the hosted services should let through. past_due stays on while Stripe retries the card. */
export const ENTITLED = ['active', 'trialing', 'past_due'];

export const store = (db: D1Database) => ({
  addAccount: (id: string) => db.prepare('INSERT OR IGNORE INTO accounts (id, created_at) VALUES (?, ?)').bind(id, Date.now()).run(),
  account: (id: string) => db.prepare('SELECT id, customer_id FROM accounts WHERE id = ?').bind(id).first<{ id: string; customer_id: string | null }>(),

  openCheckouts: async (account: string) => (await db.prepare('SELECT * FROM checkouts WHERE account_id = ? AND open = 1').bind(account).all<Checkout>()).results,
  /** Does nothing if this account already has an open checkout for the plan. */
  addCheckout: (id: string, account: string, plan: Plan, params: string) =>
    db.prepare('INSERT OR IGNORE INTO checkouts (id, account_id, plan, params, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, account, plan, params, Date.now()).run(),
  setSession: (id: string, session: string) => db.prepare('UPDATE checkouts SET session_id = ? WHERE id = ?').bind(session, id).run(),
  closeCheckout: (id: string) => db.prepare('UPDATE checkouts SET open = 0 WHERE id = ?').bind(id),
  closeSession: (session: string) => db.prepare('UPDATE checkouts SET open = 0 WHERE session_id = ?').bind(session),

  setCustomer: (account: string, customer: string) => db.prepare('UPDATE accounts SET customer_id = ? WHERE id = ? AND customer_id IS NULL').bind(customer, account),
  /** An older read, or anything after the subscription ended, changes nothing. */
  saveSubscription: (s: Subscription) =>
    db.prepare(`INSERT INTO subscriptions (id, account_id, plan, status, period_end, ends_at, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET status = excluded.status, period_end = excluded.period_end, ends_at = excluded.ends_at, synced_at = excluded.synced_at
      WHERE subscriptions.status NOT IN ('canceled', 'incomplete_expired') AND subscriptions.synced_at <= excluded.synced_at`)
      .bind(s.id, s.account_id, s.plan, s.status, s.period_end, s.ends_at, s.synced_at),
  subscriptions: async (account: string) => (await db.prepare('SELECT * FROM subscriptions WHERE account_id = ? ORDER BY synced_at DESC').bind(account).all<Subscription>()).results,

  seen: async (event: string) => !!(await db.prepare('SELECT 1 FROM events WHERE id = ?').bind(event).first()),
  markSeen: (event: string) => db.prepare('INSERT OR IGNORE INTO events (id, processed_at) VALUES (?, ?)').bind(event, Date.now()),
});

export type Store = ReturnType<typeof store>;
