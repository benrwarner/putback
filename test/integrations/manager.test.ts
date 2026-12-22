import { afterEach, describe, expect, it } from 'vitest';
import type { Connection, ConnectionDef } from '../../src/core/adapters.js';
import { ConnectionManager, CONNECTIONS, IMPORTERS, type ConnectionConfig } from '../../src/integrations/index.js';
import { context, sleep, until, you } from './helpers.js';

const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const f of cleanup.splice(0).reverse()) await f(); });

/** Records its own life as text, e.g. "a:start" */
function fake(id: string, trace: string[], over: Partial<Connection> = {}): ConnectionDef {
  return {
    id, label: id, description: '', runs: 'local', options: [],
    create: async (o) => ({
      start: async () => { trace.push(`${o.n}:start`); }, stop: async () => { trace.push(`${o.n}:stop`); },
      handle: async (e) => { trace.push(`${o.n}:${e.type}`); }, test: async () => 'fine', status: () => ({ state: 'ok' }), ...over,
    }),
  };
}
const cfg = (id: string, adapter = 'good', more: Partial<ConnectionConfig> = {}): ConnectionConfig => ({ id, adapter, label: id, enabled: true, options: { n: id }, ...more });
function manager(defs: ConnectionDef[]) {
  const c = context();
  const m = new ConnectionManager(defs, c.ctx);
  cleanup.push(() => m.stop());
  return { m, ...c, listeners: () => (c.service as any).listeners.size as number };
}

describe('ConnectionManager', () => {
  it('touches only what changed', async () => {
    const trace: string[] = [];
    const { m, service, listeners } = manager([fake('good', trace)]);
    await m.apply([cfg('a'), cfg('b'), cfg('off', 'good', { enabled: false })]);
    expect(trace).toEqual(['a:start', 'b:start']);
    expect(Object.keys(m.status())).toEqual(['a', 'b']);
    trace.length = 0;
    await m.apply([cfg('a', 'good', { label: 'Renamed' }), cfg('b', 'good', { options: { n: 'b', url: 'new' } }), cfg('c')]);
    expect(trace.sort()).toEqual(['b:start', 'b:stop', 'c:start']);
    trace.length = 0;
    await service.createPart({ name: 'X' }, you);
    await until(() => trace.length === 3);
    expect(trace.sort()).toEqual(['a:part.created', 'b:part.created', 'c:part.created']);
    trace.length = 0;
    await m.stop();
    expect(trace.sort()).toEqual(['a:stop', 'b:stop', 'c:stop']);
    expect(m.status()).toEqual({});
    expect(listeners()).toBe(0);
    await service.createPart({ name: 'Y' }, you);
    expect(trace).toHaveLength(3);
  });

  it('listens to nothing while no connection is on', async () => {
    const { m, listeners } = manager([fake('good', [])]);
    await m.apply([cfg('a', 'good', { enabled: false })]);
    expect(listeners()).toBe(0);
  });

  it('a broken connection harms neither the others nor the inventory', async () => {
    const trace: string[] = [];
    const { m, service } = manager([
      fake('good', trace),
      fake('throws', [], { start: async () => { throw new Error('No luck'); } }),
      fake('grumpy', [], { handle: () => { throw new Error('sync boom'); }, status: () => { throw new Error('bad status'); } }),
      fake('stuck', [], { handle: () => new Promise(() => {}) }),
    ]);
    await m.apply([cfg('t', 'throws'), cfg('m', 'missing'), cfg('g', 'grumpy'), cfg('s', 'stuck'), cfg('a')]);
    expect(m.status()).toMatchObject({ t: { state: 'error', detail: 'No luck' }, m: { state: 'error', detail: expect.stringMatching(/no connection type called "missing"/) }, g: { state: 'error', detail: 'bad status' }, a: { state: 'ok' } });
    const t = Date.now();
    for (let i = 0; i < 300; i++) await service.createPart({ name: `P${i}` }, you);
    expect(Date.now() - t).toBeLessThan(2000);
    await until(() => trace.filter((x) => x === 'a:part.created').length === 300);
    expect((m as any).live.get('s').inbox.length).toBeLessThanOrEqual(200);
    await expect(m.test('t')).rejects.toThrow('No luck');
    await expect(m.test('nope')).rejects.toThrow(/switched off/);
    expect(await m.test('a')).toBe('fine');
  });

  it('switching off something that is still starting closes it afterwards', async () => {
    const trace: string[] = [];
    let go!: () => void;
    const slow: ConnectionDef = { ...fake('slow', trace), create: async () => ({ start: () => new Promise<void>((r) => { go = () => { trace.push('opened'); r(); }; }), stop: async () => { trace.push('closed'); }, handle: async () => {}, test: async () => '', status: () => ({ state: 'ok' }) }) };
    const { m } = manager([slow]);
    const on = m.apply([cfg('a', 'slow')]);
    await until(() => go);
    expect(m.status()).toEqual({ a: { state: 'connecting' } });
    const off = m.apply([]);
    go();
    await on; await off;
    expect(trace).toEqual(['opened', 'closed']);
  });

  it('keeps fast changes of settings in order', async () => {
    const trace: string[] = [];
    const { m } = manager([fake('good', trace)]);
    await Promise.all([m.apply([cfg('a')]), m.apply([]), m.apply([cfg('a')])]);
    expect(trace).toEqual(['a:start', 'a:stop', 'a:start']);
    await sleep(20);
    expect(m.status()).toEqual({ a: { state: 'ok' } });
  });

  it('the built-in list is complete and every form field is described', () => {
    expect(CONNECTIONS.map((d) => d.id)).toEqual(['mqtt', 'webhook', 'ntfy', 'gotify', 'discord']);
    expect(IMPORTERS.map((d) => d.id)).toEqual(['csv', 'homebox', 'inventree']);
    for (const d of [...CONNECTIONS, ...IMPORTERS]) for (const o of d.options) {
      expect(o.label, `${d.id}.${o.key}`).toBeTruthy();
      if (/token|password|secret/i.test(o.key)) expect(o.type).toBe('secret');
    }
  });
});
