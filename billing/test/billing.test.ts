import { readFileSync } from 'node:fs';
import Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { handle } from '../src/app';
import type { Env } from '../src/config';

const ORIGIN = 'https://billing.test';
const real = new Stripe('sk_test_x');
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;

/** Stands in for Stripe's API. Signature checking is the real SDK. */
function fakeStripe() {
  const sessions = new Map<string, any>(), subs = new Map<string, any>(), keys = new Map<string, any>();
  const calls: any[] = [];
  let n = 0, broken = false;
  const api = {
    webhooks: real.webhooks,
    checkout: { sessions: {
      create: async (params: any, o: any) => {
        calls.push({ params, key: o.idempotencyKey });
        if (broken) throw new Error('timed out');
        if (!keys.has(o.idempotencyKey)) {
          const id = `cs_${++n}`;
          sessions.set(id, { id, status: 'open', url: `https://pay.test/${id}`, subscription: null, ...params });
          keys.set(o.idempotencyKey, id);
        }
        return sessions.get(keys.get(o.idempotencyKey));
      },
      retrieve: async (id: string) => { if (!sessions.has(id)) throw new Error('no such session'); return sessions.get(id); },
      expire: async (id: string) => Object.assign(sessions.get(id), { status: 'expired' }),
    } },
    subscriptions: { retrieve: async (id: string) => structuredClone(subs.get(id)) },
    billingPortal: { sessions: { create: async (p: any) => ({ url: `https://portal.test/${p.customer}` }) } },
    prices: { retrieve: async () => ({ unit_amount: 300, currency: 'usd', recurring: { interval: 'month' } }) },
  };
  /** The customer pays on the hosted page. */
  const pay = (session: string, patch: any = {}) => {
    const s = sessions.get(session), id = `sub_${++n}`, plan = s.metadata.plan;
    subs.set(id, { id, status: 'active', customer: s.customer ?? `cus_${n}`, metadata: s.subscription_data.metadata, cancel_at: null, cancel_at_period_end: false,
      items: { data: [{ current_period_end: 1_900_000_000, price: { id: s.line_items[0].price, metadata: { putback_plan: plan } } }] }, ...patch });
    Object.assign(s, { status: 'complete', subscription: id });
    return id;
  };
  return { api: api as unknown as Stripe, sessions, subs, calls, pay, break: (v: boolean) => { broken = v; } };
}
let fake: ReturnType<typeof fakeStripe>;

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false });
  for (const sql of readFileSync(new URL('../migrations/0001_billing.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '').split(';'))
    if (sql.trim()) await proxy.env.DB.prepare(sql).run();
});
afterAll(() => proxy.dispose());
beforeEach(async () => {
  for (const t of ['events', 'subscriptions', 'checkouts', 'accounts']) await proxy.env.DB.prepare(`DELETE FROM ${t}`).run();
  env = { DB: proxy.env.DB, STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_test', SESSION_SECRET: 's'.repeat(32), PRICE_CLOUD: 'price_cloud' };
  fake = fakeStripe();
});

const call = (path: string, init: RequestInit = {}) => handle(new Request(ORIGIN + path, init), env, fake.api);
const post = (path: string, body: Record<string, string> = {}, cookie = '', origin = ORIGIN) =>
  call(path, { method: 'POST', headers: { origin, cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
const cookieOf = (r: Response) => r.headers.get('set-cookie')!.split(';')[0];
async function subscribe(plan: string, cookie = '') {
  const r = await post('/checkout', { plan }, cookie);
  return { r, cookie: cookieOf(r), session: r.headers.get('location')!.split('/').pop()! };
}
let events = 0;
async function deliver(type: string, object: unknown, id = `evt_${++events}`) {
  const payload = JSON.stringify({ id, type, data: { object } });
  const signature = await real.webhooks.generateTestHeaderStringAsync({ payload, secret: 'whsec_test' });
  return call('/webhook', { method: 'POST', headers: { 'stripe-signature': signature }, body: payload });
}
const rows = async (sql: string) => (await env.DB.prepare(sql).all<any>()).results;
const account = async (cookie: string) => (await call('/account', { headers: { cookie } })).text();

describe('checkout', () => {
  it('redirects to Stripe with the plan and our own reference', async () => {
    const { r } = await subscribe('cloud');
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toBe('https://pay.test/cs_1');
    expect(fake.calls[0].params).toMatchObject({ mode: 'subscription', ui_mode: 'hosted_page', line_items: [{ price: 'price_cloud', quantity: 1 }], subscription_data: { metadata: { plan: 'cloud' } } });
  });
  it('gives a repeated click the same page', async () => {
    const first = await subscribe('cloud');
    expect((await subscribe('cloud', first.cookie)).session).toBe(first.session);
    expect(fake.sessions.size).toBe(1);
  });
  it('retries after a timeout with the same key and parameters', async () => {
    fake.break(true);
    const failed = await post('/checkout', { plan: 'cloud' });
    expect(failed.status).toBe(502);
    fake.break(false);
    await subscribe('cloud', cookieOf(failed));
    expect(fake.calls[1]).toEqual(fake.calls[0]);
  });
  it('does not sell the plan twice, and keeps the customer when someone comes back', async () => {
    const a = await subscribe('cloud');
    const id = fake.pay(a.session);
    const again = await post('/checkout', { plan: 'cloud' }, a.cookie);
    expect(again.headers.get('location')).toBe(`${ORIGIN}/account`);
    const [{ customer_id }] = await rows('SELECT customer_id FROM accounts');
    fake.subs.get(id).status = 'canceled';
    await deliver('customer.subscription.deleted', { id });
    const b = await subscribe('cloud', a.cookie);
    expect(fake.sessions.get(b.session).customer).toBe(customer_id);
  });
  it('replaces the unpaid page when the price changes', async () => {
    const a = await subscribe('cloud');
    env.PRICE_CLOUD = 'price_new';
    const b = await subscribe('cloud', a.cookie);
    expect(fake.sessions.get(a.session).status).toBe('expired');
    expect(fake.sessions.get(b.session).line_items[0].price).toBe('price_new');
  });
  it('refuses other sites, unknown plans and a live key without the switch', async () => {
    expect((await post('/checkout', { plan: 'cloud' }, '', 'https://evil.test')).status).toBe(403);
    expect((await post('/checkout', { plan: 'gold' })).status).toBe(400);
    env.STRIPE_SECRET_KEY = 'sk_live_x';
    expect((await post('/checkout', { plan: 'cloud' })).status).toBe(503);
  });
});

describe('return from Stripe', () => {
  it('records the subscription for its owner only', async () => {
    const a = await subscribe('cloud');
    fake.pay(a.session);
    expect((await call(`/welcome?session_id=${a.session}`)).status).toBe(404);
    const other = await subscribe('cloud');
    expect((await call(`/welcome?session_id=${a.session}`, { headers: { cookie: other.cookie } })).status).toBe(404);
    expect((await call(`/welcome?session_id=${a.session}`, { headers: { cookie: a.cookie } })).status).toBe(303);
    expect(await account(a.cookie)).toContain('Renews');
  });
  it('does not call an unpaid checkout finished', async () => {
    const a = await subscribe('cloud');
    expect(await (await call(`/welcome?session_id=${a.session}`, { headers: { cookie: a.cookie } })).text()).toContain('not confirmed');
  });
  it('ignores a forged cookie', async () => {
    const a = await subscribe('cloud');
    fake.pay(a.session);
    await deliver('checkout.session.completed', fake.sessions.get(a.session));
    expect(await account(a.cookie.slice(0, -4) + 'AAAA')).toContain('No subscriptions');
  });
});

describe('webhooks', () => {
  it('rejects a bad signature', async () => {
    expect((await call('/webhook', { method: 'POST', headers: { 'stripe-signature': 't=1,v1=00' }, body: '{}' })).status).toBe(400);
  });
  it('handles an event once', async () => {
    const a = await subscribe('cloud');
    fake.pay(a.session);
    expect(await (await deliver('checkout.session.completed', fake.sessions.get(a.session), 'evt_same')).text()).toBe('ok');
    expect(await (await deliver('checkout.session.completed', fake.sessions.get(a.session), 'evt_same')).text()).toBe('already handled');
    expect(await rows('SELECT * FROM subscriptions')).toHaveLength(1);
  });
  it('stores what Stripe says now, not the event’s old copy', async () => {
    const a = await subscribe('cloud');
    const id = fake.pay(a.session);
    const old = fake.subs.get(id);
    fake.subs.set(id, { ...old, status: 'past_due' });
    await deliver('customer.subscription.updated', old);
    expect((await rows('SELECT status FROM subscriptions'))[0].status).toBe('past_due');
    expect(await account(a.cookie)).toContain('payment failed');
  });
  it('never brings an ended subscription back', async () => {
    const a = await subscribe('cloud');
    const id = fake.pay(a.session);
    fake.subs.get(id).status = 'canceled';
    await deliver('customer.subscription.deleted', { id });
    fake.subs.get(id).status = 'active';
    await deliver('invoice.paid', { parent: { subscription_details: { subscription: id } } });
    expect((await rows('SELECT status FROM subscriptions'))[0].status).toBe('canceled');
  });
  it('asks Stripe to resend when the account is not saved, and records nothing', async () => {
    fake.subs.set('sub_x', { id: 'sub_x', metadata: { app: 'putback', account: 'nobody', plan: 'cloud' } });
    await expect(deliver('customer.subscription.created', { id: 'sub_x' }, 'evt_early')).rejects.toThrow('not saved');
    expect(await rows('SELECT * FROM events')).toHaveLength(0);
  });
  it('rejects a price that is not the plan’s, and ignores other products', async () => {
    const a = await subscribe('cloud');
    const id = fake.pay(a.session, { items: { data: [{ price: { metadata: { putback_plan: 'other' } } }] } });
    await deliver('customer.subscription.created', { id });
    fake.subs.set('sub_other', { id: 'sub_other', metadata: {} });
    await deliver('customer.subscription.created', { id: 'sub_other' });
    expect(await rows('SELECT * FROM subscriptions')).toHaveLength(0);
  });
});

it('sends a subscriber to the billing portal', async () => {
  const a = await subscribe('cloud');
  fake.pay(a.session);
  await deliver('checkout.session.completed', fake.sessions.get(a.session));
  const r = await post('/portal', {}, a.cookie);
  expect(r.headers.get('location')).toMatch(/^https:\/\/portal\.test\/cus_/);
});
