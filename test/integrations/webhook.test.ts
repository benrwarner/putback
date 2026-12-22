import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { Options } from '../../src/core/adapters.js';
import type { AppEvent } from '../../src/core/types.js';
import { webhook } from '../../src/integrations/webhook.js';
import { claude, context, FakeApp, reply, sleep, until, you } from './helpers.js';

const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const f of cleanup.splice(0).reverse()) await f(); });

async function setup(options: Options = {}, app = new FakeApp()) {
  if (!app.port) await app.up();
  cleanup.push(() => app.down());
  const c = context();
  const conn = await webhook.create({ url: `${app.url}/webhook/partwall`, firstRetryMs: 20, ...options }, c.ctx);
  await conn.start();
  const off = c.service.on((e) => void conn.handle(e));
  cleanup.push(async () => { off(); await conn.stop(); });
  return { ...c, app, conn };
}
const types = (app: FakeApp) => app.hits.map((h) => h.json.type);

describe('webhook', () => {
  it('posts each change once, in order, signed', async () => {
    const { service, app } = await setup({ secret: 's3cret' });
    const p = await service.createPart({ name: 'Résistance 10 kΩ', quantity: 3, lowAt: 2 }, you);
    await service.usePart(p.id, { quantity: 1 }, claude);
    await until(() => app.hits.length === 4);
    expect(types(app)).toEqual(['part.created', 'movement', 'movement', 'stock.low']);
    const h = app.hits[2]!;
    expect(h.method).toBe('POST');
    expect(h.url.pathname).toBe('/webhook/partwall');
    expect(h.json).toMatchObject({ type: 'movement', app: { name: 'Partwall', url: 'http://192.168.1.20:8480' }, data: { movement: { kind: 'used', actor: 'Claude', quantity: 1 }, part: { name: 'Résistance 10 kΩ', available: 2 } } });
    const ts = h.headers['x-partwall-timestamp'] as string;
    expect(Math.abs(Date.now() / 1000 - Number(ts))).toBeLessThan(5);
    expect(h.headers['x-partwall-signature']).toBe(`sha256=${createHmac('sha256', 's3cret').update(`${ts}.${h.body}`).digest('hex')}`);
    expect(h.headers['x-partwall-event']).toBe('movement');
    expect(h.headers['x-partwall-delivery']).toBe(h.json.id);
    expect(new Set(app.hits.map((x) => x.json.id)).size).toBe(4);
    // The n8n recipe in docs/CONNECTIONS.md signs JSON.stringify($json.body), so parsing and writing again must change nothing.
    expect(app.hits.every((x) => JSON.stringify(x.json) === x.body)).toBe(true);
  });

  it('sends only the chosen events, and no signature without a secret', async () => {
    const { service, app } = await setup({ events: 'stock.*, project.created' });
    const p = await service.createPart({ name: 'A', quantity: 1 }, you);
    await service.usePart(p.id, {}, you);
    await service.createProject({ name: 'X' });
    await until(() => app.hits.length === 2);
    await sleep(50);
    expect(types(app)).toEqual(['stock.out', 'project.created']);
    expect(app.hits[0]!.headers).not.toHaveProperty('x-partwall-signature');
  });

  it('keeps events through an outage and delivers them in order', async () => {
    const { service, app, conn } = await setup({ events: 'movement' });
    await app.down();
    const p = await service.createPart({ name: 'A', quantity: 5 }, you);
    for (let i = 0; i < 3; i++) await service.usePart(p.id, { note: `n${i}` }, you);
    await until(() => conn.status().state === 'error');
    expect(conn.status().detail).toMatch(/Nothing is listening at 127\.0\.0\.1:\d+.*3 waiting/);
    await app.up();
    await until(() => app.hits.length === 4);
    expect(app.hits.map((h) => h.json.data.movement.note)).toEqual(['', 'n0', 'n1', 'n2']);
    await until(() => conn.status().state === 'ok');
  });

  it('retries a busy app with the same id and waits as long as it asks', async () => {
    let n = 0;
    const app = new FakeApp((_h, res) => (++n < 3 ? reply(res, 503, {}, n === 1 ? { 'retry-after': '1' } : {}) : reply(res, 200, {})));
    const { service } = await setup({ events: 'part.created' }, app);
    await service.createPart({ name: 'A' }, you);
    await until(() => app.hits.length === 3);
    expect(new Set(app.hits.map((h) => h.json.id)).size).toBe(1);
    expect(app.hits[1]!.at - app.hits[0]!.at).toBeGreaterThanOrEqual(950);
  });

  it('gives up on an event the app refuses, so the next one still gets through', async () => {
    const app = new FakeApp((h, res) => reply(res, h.json.data.part.name === 'Bad' ? 400 : h.json.data.part.name === 'Ugly' ? 500 : 200, { message: 'nope' }));
    const { service, conn } = await setup({ events: 'part.created' }, app);
    await service.createPart({ name: 'Bad' }, you);
    await until(() => conn.status().state === 'error');
    expect(conn.status().detail).toMatch(/\(400\): nope/);
    await service.createPart({ name: 'Ugly' }, you);
    await service.createPart({ name: 'Good' }, you);
    await until(() => app.hits.some((h) => h.json.data.part.name === 'Good'));
    expect(app.hits.map((h) => h.json.data.part.name)).toEqual(['Bad', ...Array(6).fill('Ugly'), 'Good']);
  });

  it('drops the oldest beyond 200 waiting, and stops promptly while the app is down', async () => {
    const { service, app, conn } = await setup({ events: 'part.created', firstRetryMs: 100_000 });
    await app.down();
    const part = await service.createPart({ name: 'first' }, you);
    for (let i = 0; i < 250; i++) await conn.handle({ type: 'part.created', part: { ...part, name: `p${i}` } } as AppEvent);
    await until(() => conn.status().state === 'error');
    expect(conn.status().detail).toMatch(/200 waiting, 50 dropped/);
    const t = Date.now();
    await conn.stop();
    expect(Date.now() - t).toBeLessThan(500);
  });

  it('does not follow redirects, and gives readable problems', async () => {
    const app = new FakeApp((_h, res) => reply(res, 302, '', { location: 'http://elsewhere/' }));
    const { conn, ctx } = await setup({}, app);
    await expect(conn.test()).rejects.toThrow(/redirects somewhere else/);
    app.answer = (_h, res) => reply(res, 200, {});
    await expect(conn.test()).resolves.toMatch(/Sent a test event/);
    expect(app.hits.at(-1)!.json.type).toBe('test');
    const auth = await webhook.create({ url: app.url.replace('//', '//ben:p%40ss@') }, ctx);
    await auth.test();
    expect(app.hits.at(-1)!.headers.authorization).toBe(`Basic ${Buffer.from('ben:p@ss').toString('base64')}`);
    await expect(webhook.create({ url: app.url, events: 'part.exploded' }, ctx)).rejects.toThrow(/no event called "part.exploded"/);
    await expect(webhook.create({ url: 'n8n.local/x' }, ctx)).rejects.toThrow(/not a full address/);
    await expect(webhook.create({ url: 'file:///etc/passwd' }, ctx)).rejects.toThrow(/http:\/\/ or https/);
  });
});
