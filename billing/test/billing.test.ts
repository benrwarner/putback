import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { handle } from '../src/app';
import { authorize } from '../src/oauth';
import type { Env } from '../src/config';

const ORIGIN = 'https://billing.test';
const real = new Stripe('sk_test_x');
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;

/** Stands in for Stripe's API. Signature checking is the real SDK. */
function fakeStripe() {
  const sessions = new Map<string, any>(), subs = new Map<string, any>(), keys = new Map<string, any>(), customers = new Map<string, string>();
  const invoices: any[] = [], refunds: string[] = [];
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
    subscriptions: {
      retrieve: async (id: string) => structuredClone(subs.get(id)),
      cancel: async (id: string) => Object.assign(subs.get(id), { status: 'canceled' }),
      list: async function* ({ customer }: any) { for (const s of subs.values()) if (s.customer === customer) yield structuredClone(s); },
    },
    invoices: { list: async function* ({ customer }: any) { for (const i of invoices) if (i.customer === customer) yield i; } },
    invoicePayments: { list: async function* ({ invoice }: any) { yield { payment: { type: 'payment_intent', payment_intent: `pi_${invoice}` } }; } },
    refunds: { create: async ({ payment_intent }: any) => {
      if (refunds.includes(payment_intent)) throw Object.assign(new Error('refunded'), { code: 'charge_already_refunded' });
      refunds.push(payment_intent);
      return { amount: 500, currency: 'usd' };
    } },
    customers: { update: async (id: string, p: any) => { customers.set(id, p.email); } },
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
  /** A paid invoice for a subscription, so many days old. */
  const invoice = (subscription: string, daysAgo: number, id = `in_${++n}`) => {
    const s = subs.get(subscription);
    invoices.push({ id, customer: s.customer, amount_paid: 500, status_transitions: { paid_at: Math.floor(Date.now() / 1000) - daysAgo * 86400 }, parent: { subscription_details: { metadata: s.metadata } } });
    return id;
  };
  return { api: api as unknown as Stripe, invoice, refunds, sessions, subs, customers, calls, pay, break: (v: boolean) => { broken = v; } };
}
let fake: ReturnType<typeof fakeStripe>;

const mail = {
  sent: [] as { to: string; text: string }[],
  fail: false,
  binding: { send: async (m: any) => { if (mail.fail) throw new Error('no such domain'); mail.sent.push(m); return { messageId: 'm' }; } } as unknown as SendEmail,
};

const cloud = {
  purged: [] as string[],
  fail: false,
  binding: { purge: async (id: string) => { if (cloud.fail) throw new Error('storage is down'); cloud.purged.push(id); } },
};

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false });
  for (const file of ['0001_billing.sql', '0002_accounts.sql', '0003_oauth.sql', '0004_manage_account.sql'])
    for (const sql of readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8').replace(/--.*$/gm, '').split(';'))
      if (sql.trim()) await proxy.env.DB.prepare(sql).run();
});
afterAll(() => proxy.dispose());
beforeEach(async () => {
  for (const t of ['events', 'subscriptions', 'checkouts', 'login_links', 'sessions', 'tokens', 'oauth_codes', 'oauth_clients', 'deleted_accounts', 'accounts']) await proxy.env.DB.prepare(`DELETE FROM ${t}`).run();
  env = { DB: proxy.env.DB, STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_test', PRICE_CLOUD: 'price_cloud', EMAIL: mail.binding, EMAIL_FROM: 'sign-in@billing.test', CLOUD: cloud.binding };
  cloud.purged.length = 0;
  cloud.fail = false;
  mail.sent.length = 0;
  mail.fail = false;
  fake = fakeStripe();
});

const call = (path: string, init: RequestInit = {}) => handle(new Request(ORIGIN + path, init), env, fake.api);
const post = (path: string, body: Record<string, string> = {}, cookie = '', origin = ORIGIN) =>
  call(path, { method: 'POST', headers: { origin, cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
const cookieOf = (r: Response) => r.headers.get('set-cookie')!.split(';')[0];
const linkIn = (m: { text: string }) => new URL(m.text.match(/https:\S+/)![0]);
let people = 0;
async function signIn(email = `person${++people}@example.com`) {
  expect((await post('/signin', { email })).status).toBe(200);
  const token = linkIn(mail.sent.at(-1)!).searchParams.get('token')!;
  return cookieOf(await post('/signin/verify', { token }));
}
async function subscribe(plan: string, cookie?: string) {
  cookie ??= await signIn();
  const r = await post('/checkout', { plan }, cookie);
  return { r, cookie, session: r.headers.get('location')!.split('/').pop()! };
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
    const cookie = await signIn();
    expect((await post('/checkout', { plan: 'cloud' }, cookie)).status).toBe(502);
    fake.break(false);
    await subscribe('cloud', cookie);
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
    expect((await call(`/welcome?session_id=${a.session}`)).headers.get('location')).toBe(`${ORIGIN}/signin`);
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
    expect((await call('/account', { headers: { cookie: a.cookie.slice(0, -4) + 'AAAA' } })).headers.get('location')).toBe(`${ORIGIN}/signin`);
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

describe('sign-in', () => {
  const tokenFor = (i: number) => linkIn(mail.sent[i]!).searchParams.get('token')!;

  it('emails a link that opens without being used, then works once', async () => {
    await post('/signin', { email: '  Ada@Example.com ' });
    expect(mail.sent[0]!.to).toBe('ada@example.com');
    const link = linkIn(mail.sent[0]!);
    for (let i = 0; i < 2; i++) expect(await (await call(link.pathname + link.search)).text()).toContain('ada@example.com');
    const r = await post('/signin/verify', { token: tokenFor(0) });
    expect(r.headers.get('set-cookie')).toMatch(/^__Host-pb=[\w-]{43}; .*HttpOnly; Secure; SameSite=Lax/);
    expect((await post('/signin/verify', { token: tokenFor(0) })).status).toBe(400);
    expect(await account(cookieOf(r))).toContain('Signed in as ada@example.com');
  });
  it('gives the same address the same account', async () => {
    await signIn('ada@example.com');
    await signIn('ADA@example.com');
    expect(await rows('SELECT * FROM accounts')).toHaveLength(1);
  });
  it('rejects an old link and an expired session', async () => {
    await post('/signin', { email: 'ada@example.com' });
    await env.DB.prepare('UPDATE login_links SET expires_at = 1').run();
    expect((await post('/signin/verify', { token: tokenFor(0) })).status).toBe(400);
    const cookie = await signIn();
    await env.DB.prepare('UPDATE sessions SET expires_at = 1').run();
    expect((await call('/account', { headers: { cookie } })).status).toBe(303);
  });
  it('saves no secret that could be replayed', async () => {
    const cookie = await signIn();
    const saved = JSON.stringify([await rows('SELECT * FROM login_links'), await rows('SELECT * FROM sessions')]);
    expect(saved).not.toContain(cookie.split('=')[1]);
    expect(saved).not.toContain(tokenFor(0));
  });
  it('limits emails to one address, even when asked all at once', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => post('/signin', { email: 'ada@example.com' })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    expect(mail.sent).toHaveLength(3);
  });
  it('limits emails from one network', async () => {
    for (let i = 0; i < 10; i++) await post('/signin', { email: `p${i}@example.com` });
    expect((await post('/signin', { email: 'last@example.com' })).status).toBe(429);
  });
  it('refuses bad addresses, other sites, and runs closed without a sender', async () => {
    for (const email of ['nobody', 'a@b', 'a@b.com\nbcc:c@d.com', 'a@b.com,c@d.com']) expect((await post('/signin', { email })).status).toBe(400);
    expect((await post('/signin', { email: 'ada@example.com' }, '', 'https://evil.test')).status).toBe(403);
    env.EMAIL_FROM = '';
    expect((await post('/signin', { email: 'ada@example.com' })).status).toBe(503);
    expect(mail.sent).toHaveLength(0);
  });
  it('does not count a link whose email failed', async () => {
    mail.fail = true;
    for (let i = 0; i < 4; i++) expect((await post('/signin', { email: 'ada@example.com' })).status).toBe(502);
    expect(await rows('SELECT * FROM login_links')).toHaveLength(0);
  });
  it('signs out here or everywhere', async () => {
    const [a, b, c] = [await signIn('ada@example.com'), await signIn('ada@example.com'), await signIn('ada@example.com')];
    await post('/signout', {}, a);
    expect((await call('/account', { headers: { cookie: a } })).status).toBe(303);
    expect((await call('/account', { headers: { cookie: b } })).status).toBe(200);
    await post('/signout/everywhere', {}, b);
    expect((await call('/account', { headers: { cookie: c } })).status).toBe(303);
  });
  it('asks for sign-in before checkout, and gives Stripe the address', async () => {
    expect((await post('/checkout', { plan: 'cloud' })).headers.get('location')).toBe(`${ORIGIN}/signin`);
    await subscribe('cloud', await signIn('ada@example.com'));
    expect(fake.calls[0].params.customer_email).toBe('ada@example.com');
  });
});

describe('access tokens', () => {
  const me = (token: string) => call('/api/me', { headers: { authorization: `Bearer ${token}` } });
  async function makeToken(cookie: string, name = 'Workshop') {
    const r = await post('/tokens', { name }, cookie);
    return (await r.text()).match(/pbk_[\w-]{43}/)![0];
  }

  it('names the account and whether it has paid', async () => {
    const a = await subscribe('cloud');
    const token = await makeToken(a.cookie);
    expect(await (await me(token)).json()).toMatchObject({ entitled: false });
    fake.pay(a.session);
    await deliver('checkout.session.completed', fake.sessions.get(a.session));
    const [{ id }] = await rows('SELECT id FROM accounts');
    expect(await (await me(token)).json()).toEqual({ account: id, entitled: true });
    expect(await account(a.cookie)).toContain('Last used');
    expect(await account(a.cookie)).not.toContain(token);
  });
  it('can be revoked only by its owner', async () => {
    const mine = await signIn(), theirs = await signIn();
    const token = await makeToken(mine, '<script>');
    expect(await account(mine)).not.toContain('<script>');
    const [{ id }] = await rows('SELECT id FROM tokens');
    await post('/tokens/revoke', { id }, theirs);
    expect((await me(token)).status).toBe(200);
    await post('/tokens/revoke', { id }, mine);
    expect((await me(token)).status).toBe(401);
  });
  it('stops at twenty', async () => {
    const cookie = await signIn();
    for (let i = 0; i < 20; i++) await makeToken(cookie);
    expect((await post('/tokens', { name: 'one more' }, cookie)).status).toBe(409);
  });
});

describe('apps that sign in with OAuth', () => {
  const callback = 'https://claude.ai/api/mcp/auth_callback';
  const verifier = 'v'.repeat(43);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const form = (path: string, body: Record<string, string>) => call(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const register = async (redirect = callback) => ((await (await call('/oauth/register', { method: 'POST', body: JSON.stringify({ client_name: 'Claude', redirect_uris: [redirect] }) })).json()) as { client_id: string }).client_id;
  const ask = (client_id: string, redirect = callback) => ({ response_type: 'code', client_id, redirect_uri: redirect, state: 's1', code_challenge: challenge, code_challenge_method: 'S256' });
  const me = async (t: string) => (await call('/api/me', { headers: { authorization: `Bearer ${t}` } })).status;
  const codeFrom = async (client: string, cookie: string, redirect = callback) =>
    new URL((await post('/oauth/authorize', { ...ask(client, redirect), allow: 'yes' }, cookie)).headers.get('location')!).searchParams.get('code')!;
  const exchange = (client_id: string, code: string, more: Record<string, string> = {}) => form('/oauth/token', { grant_type: 'authorization_code', client_id, code, redirect_uri: callback, code_verifier: verifier, ...more });

  it('connects after the person signs in and allows it, and the token can be renewed once', async () => {
    const client = await register();
    const path = `/oauth/authorize?${new URLSearchParams(ask(client))}`;
    const first = await call(path);
    expect(first.headers.get('location')).toBe(`${ORIGIN}/signin`);
    await post('/signin', { email: 'oauth@example.com' });
    const link = linkIn(mail.sent.at(-1)!).searchParams.get('token')!;
    const signedIn = await post('/signin/verify', { token: link }, cookieOf(first));
    expect(signedIn.headers.get('location')).toBe(ORIGIN + path);
    const cookie = cookieOf(signedIn);

    const consent = await (await call(path, { headers: { cookie } })).text();
    expect(consent).toContain('claude.ai');
    const code = await codeFrom(client, cookie);
    const t = (await (await exchange(client, code)).json()) as { access_token: string; refresh_token: string; expires_in: number };
    expect(t.expires_in).toBe(3600);
    expect(await me(t.access_token)).toBe(200);
    expect((await exchange(client, code)).status).toBe(400);

    const renew = () => form('/oauth/token', { grant_type: 'refresh_token', client_id: client, refresh_token: t.refresh_token });
    const next = (await (await renew()).json()) as { access_token: string };
    expect([await me(next.access_token), await me(t.access_token)]).toEqual([200, 401]);
    expect(await (await renew()).json()).toMatchObject({ error: 'invalid_grant' });

    await env.DB.prepare('UPDATE tokens SET expires_at = 1').run();
    expect(await me(next.access_token)).toBe(401);
  });

  it('refuses a wrong verifier, another return address, another site and a refusal', async () => {
    const client = await register(), cookie = await signIn();
    expect((await exchange(client, await codeFrom(client, cookie), { code_verifier: 'w'.repeat(43) })).status).toBe(400);
    const elsewhere = await call(`/oauth/authorize?${new URLSearchParams(ask(client, 'https://evil.test/cb'))}`, { headers: { cookie } });
    expect([elsewhere.status, elsewhere.headers.get('location')]).toEqual([400, null]);
    expect((await post('/oauth/authorize', { ...ask(client), allow: 'yes' }, cookie, 'https://evil.test')).status).toBe(403);
    const no = await post('/oauth/authorize', { ...ask(client), allow: 'no' }, cookie);
    expect(no.headers.get('location')).toContain('error=access_denied');
    expect((await call('/oauth/register', { method: 'POST', body: JSON.stringify({ redirect_uris: ['http://evil.test/cb'] }) })).status).toBe(400);
  });

  it('reads an app that describes itself, but not an oversized description', async () => {
    const id = 'https://app.test/client.json', cookie = await signIn();
    const path = `/oauth/authorize?${new URLSearchParams(ask(id))}`;
    const open = async (extra: string) => authorize(env, new Request(ORIGIN + path, { headers: { cookie } }), { id: 'a', email: 'a@example.com', customer_id: null },
      (async () => new Response(JSON.stringify({ client_id: id, client_name: 'Described', redirect_uris: [callback], extra }))) as typeof fetch);
    expect(await (await open('')).text()).toContain('Described');
    expect((await open('x'.repeat(30_000))).status).toBe(400);
  });

  it('lets a program on this machine use any port', async () => {
    const client = await register('http://localhost/callback'), cookie = await signIn();
    const r = await call(`/oauth/authorize?${new URLSearchParams(ask(client, 'http://localhost:4123/callback'))}`, { headers: { cookie } });
    expect(await r.text()).toContain('program on this computer');
  });
});

const confirmToken = () => linkIn(mail.sent.at(-1)!).searchParams.get('token')!;

describe('changing the email address', () => {
  it('moves the account once the new address confirms, and ends other sessions', async () => {
    const here = await signIn('old@example.com'), there = await signIn('old@example.com');
    await post('/signin', { email: 'old@example.com' });
    const stale = confirmToken();
    await post('/account/email', { email: 'New@Example.com' }, here);
    expect(mail.sent.at(-1)!.to).toBe('new@example.com');
    const token = confirmToken();
    expect(await (await call(`/account/confirm?token=${token}`, { headers: { cookie: here } })).text()).toContain('new@example.com');
    expect((await post('/account/confirm', { token }, here)).status).toBe(200);
    expect(await account(here)).toContain('Signed in as new@example.com');
    expect((await call('/account', { headers: { cookie: there } })).status).toBe(303);
    expect((await post('/signin/verify', { token: stale })).status).toBe(400);
    expect(mail.sent.at(-1)!.to).toBe('old@example.com');
    expect(await rows('SELECT * FROM accounts')).toHaveLength(1);
  });
  it('can only be confirmed by that account, and is never a sign-in link', async () => {
    const mine = await signIn('me@example.com'), other = await signIn('other@example.com');
    await post('/account/email', { email: 'typo@example.com' }, mine);
    const token = confirmToken();
    expect((await post('/account/confirm', { token })).status).toBe(401);
    expect((await post('/account/confirm', { token }, other)).status).toBe(400);
    expect((await post('/signin/verify', { token })).status).toBe(400);
    expect((await post('/account/confirm', { token }, mine, 'https://evil.test')).status).toBe(403);
    expect((await post('/account/confirm', { token }, mine)).status).toBe(200);
  });
  it('does not take over an address that has an account', async () => {
    await signIn('taken@example.com');
    const mine = await signIn('me@example.com');
    await post('/account/email', { email: 'taken@example.com' }, mine);
    expect((await post('/account/confirm', { token: confirmToken() }, mine)).status).toBe(409);
    expect(await account(mine)).toContain('me@example.com');
  });
  it('tells Stripe', async () => {
    const a = await subscribe('cloud');
    fake.pay(a.session);
    await deliver('checkout.session.completed', fake.sessions.get(a.session));
    await post('/account/email', { email: 'moved@example.com' }, a.cookie);
    await post('/account/confirm', { token: confirmToken() }, a.cookie);
    expect([...fake.customers.values()]).toEqual(['moved@example.com']);
  });
});

describe('deleting an account', () => {
  async function ask(cookie: string) {
    await post('/account/delete', {}, cookie);
    return confirmToken();
  }
  const left = async () => (await rows(`SELECT (SELECT COUNT(*) FROM accounts) + (SELECT COUNT(*) FROM subscriptions) + (SELECT COUNT(*) FROM checkouts)
    + (SELECT COUNT(*) FROM tokens) + (SELECT COUNT(*) FROM sessions) + (SELECT COUNT(*) FROM login_links) AS n`))[0].n;

  it('cancels, erases and forgets, and accepts Stripe\u2019s late events', async () => {
    const a = await subscribe('cloud');
    const id = fake.pay(a.session);
    await deliver('checkout.session.completed', fake.sessions.get(a.session));
    await post('/tokens', { name: 'x' }, a.cookie);
    const [{ id: account_id }] = await rows('SELECT id FROM accounts');
    const token = await ask(a.cookie);
    expect(fake.subs.get(id).status).toBe('active');
    const r = await post('/account/confirm', { token }, a.cookie);
    expect(r.status).toBe(200);
    expect(r.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(fake.subs.get(id).status).toBe('canceled');
    expect(cloud.purged).toEqual([account_id]);
    expect(await left()).toBe(0);
    expect((await deliver('customer.subscription.deleted', { id })).status).toBe(200);
  });
  it('cancels a payment our database has not heard of, and closes an unpaid checkout', async () => {
    const paid = await subscribe('cloud');
    const id = fake.pay(paid.session);
    await post('/account/confirm', { token: await ask(paid.cookie) }, paid.cookie);
    expect(fake.subs.get(id).status).toBe('canceled');
    const unpaid = await subscribe('cloud');
    await post('/account/confirm', { token: await ask(unpaid.cookie) }, unpaid.cookie);
    expect(fake.sessions.get(unpaid.session).status).toBe('expired');
  });
  async function paidAccount(...daysAgo: number[]) {
    const a = await subscribe('cloud');
    const id = fake.pay(a.session);
    await deliver('checkout.session.completed', fake.sessions.get(a.session));
    const ids = daysAgo.map((d) => fake.invoice(id, d));
    return { ...a, sub: id, invoices: ids };
  }
  const remove = async (cookie: string) => (await post('/account/confirm', { token: await ask(cookie) }, cookie)).text();

  it('refunds a first payment made within 14 days, and says so', async () => {
    const a = await paidAccount(13);
    expect(await remove(a.cookie)).toContain('$5.00 was refunded');
    expect(fake.refunds).toEqual([`pi_${a.invoices[0]}`]);
  });
  it('refunds nothing after 14 days, even when a later payment is recent', async () => {
    const a = await paidAccount(45, 15, 1);
    expect(await remove(a.cookie)).not.toContain('refunded');
    expect(fake.refunds).toEqual([]);
    expect(fake.subs.get(a.sub).status).toBe('canceled');
  });
  it('still deletes when support has already refunded it', async () => {
    const a = await paidAccount(2);
    fake.refunds.push(`pi_${a.invoices[0]}`);
    expect(await remove(a.cookie)).toContain('Account deleted');
    expect(await left()).toBe(0);
  });
  it('leaves other accounts alone', async () => {
    const mine = await signIn(), theirs = await signIn();
    await post('/account/confirm', { token: await ask(mine) }, mine);
    expect((await call('/account', { headers: { cookie: theirs } })).status).toBe(200);
    expect(await rows('SELECT * FROM accounts')).toHaveLength(1);
  });
  it('can be repeated when erasing the data fails', async () => {
    const cookie = await signIn('retry@example.com');
    cloud.fail = true;
    expect((await post('/account/confirm', { token: await ask(cookie) }, cookie)).status).toBe(502);
    expect(await rows('SELECT * FROM accounts')).toHaveLength(1);
    cloud.fail = false;
    const again = await signIn('retry@example.com');
    expect((await post('/account/confirm', { token: await ask(again) }, again)).status).toBe(200);
    expect(await left()).toBe(0);
  });
  it('is closed when the hosted data cannot be reached', async () => {
    const cookie = await signIn();
    delete env.CLOUD;
    expect((await post('/account/delete', {}, cookie)).status).toBe(503);
  });
});
