import { afterEach, describe, expect, it } from 'vitest';
import type { ConnectionContext, ConnectionDef, Options } from '../../src/core/adapters.js';
import { discord } from '../../src/integrations/discord.js';
import { gotify } from '../../src/integrations/gotify.js';
import { ntfy } from '../../src/integrations/ntfy.js';
import { claude, context, FakeApp, reply, sleep, until, you } from './helpers.js';

const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const f of cleanup.splice(0).reverse()) await f(); });

async function setup(def: ConnectionDef, options: (url: string) => Options, over: Partial<ConnectionContext> = {}) {
  const app = await new FakeApp().up();
  cleanup.push(() => app.down());
  const c = context(over);
  const conn = await def.create({ quietMs: 120, firstRetryMs: 20, ...options(app.url) }, c.ctx);
  await conn.start();
  const off = c.service.on((e) => void conn.handle(e));
  cleanup.push(async () => { off(); await conn.stop(); });
  return { ...c, app, conn };
}
const viaNtfy = (more: Options = {}) => (url: string) => ({ url, topic: 'parts', ...more });

describe('notifications', () => {
  it('ntfy: one part, one clear message', async () => {
    const { service, app } = await setup(ntfy, viaNtfy({ token: 'tk_abc' }));
    const p = await service.createPart({ name: '10k resistor', quantity: 10, lowAt: 4, shelf: '2', bucket: '14' }, you);
    await service.usePart(p.id, { quantity: 7 }, you);
    await until(() => app.hits.length);
    const h = app.hits[0]!;
    expect([h.method, h.url.pathname, h.headers.authorization]).toEqual(['POST', '/', 'Bearer tk_abc']);
    expect(h.json).toEqual({ topic: 'parts', title: '10k resistor is running low', message: '3 left in shelf 2, bucket 14.', priority: 3, tags: ['warning'], click: 'http://192.168.1.20:8480' });
  });

  it('a burst becomes one message, and a part that was refilled in time is left out', async () => {
    const { service, app } = await setup(ntfy, viaNtfy());
    const make = (name: string, quantity: number, lowAt: number) => service.createPart({ name, quantity, lowAt }, you);
    const [a, b, c] = [await make('A', 5, 2), await make('B', 5, 0), await make('C', 1, 0)];
    await service.usePart(a.id, { quantity: 3 }, claude);
    await service.usePart(b.id, { quantity: 5 }, claude);
    await service.usePart(c.id, {}, claude);
    await service.returnPart(c.id, {}, claude);
    await until(() => app.hits.length);
    await sleep(200);
    expect(app.hits).toHaveLength(1);
    expect(app.hits[0]!.json).toMatchObject({ title: '1 part out, 1 running low', message: 'B: out, none left\nA: running low, 2 left', priority: 4 });
  });

  it('long lists are cut, and steady traffic cannot hold a message back forever', async () => {
    const { service, app } = await setup(ntfy, viaNtfy({ quietMs: 60 }));
    const ids: string[] = [];
    for (let i = 0; i < 40; i++) ids.push((await service.createPart({ name: `Part ${i}`, quantity: 1 }, you)).id);
    const t = Date.now();
    for (const id of ids) { await service.usePart(id, {}, you); await sleep(30); }
    expect(app.hits.length).toBeGreaterThanOrEqual(1);
    expect(app.hits[0]!.at - t).toBeLessThan(1100);
    expect(app.hits[0]!.json.message.split('\n')).toHaveLength(11);
    expect(app.hits[0]!.json.message).toMatch(/and \d+ more$/);
  });

  it('stays quiet about ordinary moves unless asked, and then only tells about agents', async () => {
    const off = await setup(ntfy, viaNtfy());
    const on = await setup(ntfy, viaNtfy({ agentMoves: true }));
    for (const { service } of [off, on]) {
      const p = await service.createPart({ name: 'Relay', quantity: 9 }, you);
      await service.usePart(p.id, { quantity: 2 }, claude);
      await service.usePart(p.id, { quantity: 1 }, you);
    }
    await until(() => on.app.hits.length);
    await sleep(200);
    expect(off.app.hits).toHaveLength(0);
    expect(on.app.hits).toHaveLength(1);
    expect(on.app.hits[0]!.json).toMatchObject({ title: 'Parts moved by Claude', message: 'Claude took 2 x Relay', priority: 2 });
  });

  it('sends what is pending when it is stopped', async () => {
    const { service, app, conn } = await setup(ntfy, viaNtfy({ quietMs: 60_000 }));
    const p = await service.createPart({ name: 'Fuse', quantity: 1 }, you);
    await service.usePart(p.id, {}, you);
    await conn.stop();
    expect(app.hits.map((h) => h.json.title)).toEqual(['Fuse is out']);
  });

  it('gotify: works below a subfolder and sends the app token', async () => {
    const { service, app, conn } = await setup(gotify, (url) => ({ url: `${url}/gotify/`, token: 'Aabc' }));
    const p = await service.createPart({ name: 'Fuse', quantity: 1, shelf: '1' }, you);
    await service.usePart(p.id, {}, you);
    await until(() => app.hits.length);
    const h = app.hits[0]!;
    expect([h.url.pathname, h.headers['x-gotify-key']]).toEqual(['/gotify/message', 'Aabc']);
    expect(h.json).toEqual({ title: 'Fuse is out', message: 'None left in shelf 1.', priority: 8, extras: { 'client::notification': { click: { url: 'http://192.168.1.20:8480' } } } });
    app.answer = (_h, res) => reply(res, 401, { error: 'Unauthorized', errorCode: 401, errorDescription: 'you need to provide a valid access token' });
    await expect(conn.test()).rejects.toThrow(/Gotify refused the login \(401\)/);
  });

  it('discord: part names cannot ping people or format text, and the address never leaks', async () => {
    const { service, app, conn, logs } = await setup(discord, (url) => ({ url: `${url}/api/webhooks/123/very-secret` }));
    const p = await service.createPart({ name: '@everyone *M3* nut', quantity: 1 }, you);
    await service.usePart(p.id, {}, you);
    await until(() => app.hits.length);
    const h = app.hits[0]!;
    expect(h.url.pathname + h.url.search).toBe('/api/webhooks/123/very-secret?wait=true');
    expect(h.json.allowed_mentions).toEqual({ parse: [] });
    expect(h.json.embeds[0]).toEqual({ title: '@everyone \\*M3\\* nut is out', description: 'None left.', url: 'http://192.168.1.20:8480', color: 0xb3261e });
    await app.down();
    const err = await conn.test().catch((e) => e.message);
    expect(err).toMatch(/Nothing is listening/);
    await service.restock(p.id, {}, you); await service.usePart(p.id, {}, you);
    await until(() => conn.status().state === 'error');
    expect(JSON.stringify([err, logs, conn.status()])).not.toContain('very-secret');
    await expect(discord.create({ url: 'https://discord.com/channels/1' }, context().ctx)).rejects.toThrow(/not a Discord webhook/);
  });

  it('waits when Discord limits the rate', async () => {
    const { service, app } = await setup(discord, (url) => ({ url: `${url}/api/webhooks/1/x` }), { publicUrl: 'http://localhost:8480' });
    let n = 0;
    app.answer = (_h, res) => (++n === 1 ? reply(res, 429, { message: 'You are being rate limited.', retry_after: 0.5 }, { 'retry-after': '1' }) : reply(res, 200, {}));
    const p = await service.createPart({ name: 'Fuse', quantity: 1 }, you);
    await service.usePart(p.id, {}, you);
    await until(() => app.hits.length === 2);
    expect(app.hits[1]!.at - app.hits[0]!.at).toBeGreaterThanOrEqual(950);
    expect(app.hits[1]!.json.embeds[0]).not.toHaveProperty('url');
  });

  it('refuses a topic that is an address', async () => {
    await expect(ntfy.create({ topic: 'https://ntfy.sh/parts' }, context().ctx)).rejects.toThrow(/Leave out the server address/);
  });
});
