import mqttLib from 'mqtt';
import { afterEach, describe, expect, it } from 'vitest';
import type { Connection, ConnectionContext, Options } from '../../src/core/adapters.js';
import { discoveryPayload, mqtt } from '../../src/integrations/mqtt.js';
import { claude, context, sleep, startBroker, until, you, type Broker } from './helpers.js';

const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const f of cleanup.splice(0).reverse()) await f(); });

async function broker(o?: { port?: number; password?: string }) { const b = await startBroker(o); cleanup.push(() => b.close()); return b; }

/** Plays Home Assistant: keeps every message, in order. */
async function listener(b: Broker, filter = '#', auth: object = {}) {
  const seen: { topic: string; body: string; retain: boolean }[] = [];
  const client = await mqttLib.connectAsync(b.url, { ...auth, reconnectPeriod: 0 });
  cleanup.push(() => client.end(true));
  client.on('message', (topic, payload, p) => seen.push({ topic, body: payload.toString(), retain: p.retain }));
  await client.subscribeAsync(filter);
  const last = (topic: string) => { const m = seen.findLast((x) => x.topic === topic); return m && (m.body.startsWith('{') ? JSON.parse(m.body) : m.body); };
  return { seen, client, last, count: (topic: string) => seen.filter((x) => x.topic === topic).length };
}

async function start(b: { url: string }, ctx: ConnectionContext, more: Options = {}): Promise<Connection> {
  const c = await mqtt.create({ url: b.url, retryMs: 50, ...more }, ctx);
  const off = ctx.service.on((e) => void c.handle(e));
  await c.start();
  cleanup.push(async () => { off(); await c.stop(); });
  return c;
}

describe('MQTT', () => {
  it('announces the device and publishes retained state that follows stock', async () => {
    const b = await broker();
    const { ctx, service } = context();
    const ha = await listener(b);
    const r = await service.createPart({ name: '10k resistor', quantity: 50, lowAt: 10, shelf: '2', bucket: '14' }, you);
    const project = await service.createProject({ name: 'Weather station' });
    const c = await start(b, ctx);
    await until(() => ha.last('partwall/summary'), 'summary');
    expect(ha.last('partwall/status')).toBe('online');
    expect(ha.last('partwall/summary')).toMatchObject({ units: 50, available: 50, inProjects: 0, low: 0, out: 0 });
    expect(c.status()).toEqual({ state: 'ok' });

    await service.usePart(r.id, { quantity: 42, projectId: project.id }, claude);
    await until(() => ha.last('partwall/summary').inProjects === 42, 'new state');
    expect(ha.last('partwall/summary')).toMatchObject({ units: 50, available: 8, low: 1, out: 0 });
    expect(ha.last('partwall/low')).toEqual({ parts: [{ name: '10k resistor', available: 8, shelf: '2', bucket: '14' }], total: 1 });
    expect(await until(() => ha.last('partwall/last_movement')?.kind === 'used' && ha.last('partwall/last_movement'))).toMatchObject({ text: 'Claude took 42 x 10k resistor for Weather station', actor: 'Claude', available: 8 });

    // A Home Assistant that connects later still gets everything.
    const late = await listener(b);
    await until(() => late.last('partwall/last_movement') && late.last('homeassistant/device/partwall/config'));
    expect(late.seen.every((m) => m.retain)).toBe(true);
    expect(late.last('homeassistant/device/partwall/config')).toEqual(JSON.parse(JSON.stringify(discoveryPayload('partwall', ctx))));
  });

  it('uses only options Home Assistant documents', () => {
    // From home-assistant.io: integrations/mqtt (device discovery payload), sensor.mqtt and binary_sensor.mqtt. The same payload
    // was also tried by hand with a real Home Assistant 2026.12, where all seven entities appeared.
    const common = ['platform', 'unique_id', 'name', 'icon', 'device_class', 'state_topic', 'value_template', 'json_attributes_topic'];
    const allowed: Record<string, string[]> = { sensor: [...common, 'unit_of_measurement', 'state_class'], binary_sensor: common };
    const p = discoveryPayload('home/parts', { appName: 'Partwall', publicUrl: 'http://10.0.0.5:8480' });
    expect(Object.keys(p).sort()).toEqual(['availability', 'components', 'device', 'origin', 'state_topic']);
    expect(p.device).toMatchObject({ identifiers: ['home_parts'], configuration_url: 'http://10.0.0.5:8480' });
    expect(p.origin.name).toBeTruthy();
    const all = Object.values(p.components);
    expect(new Set(all.map((c) => c.unique_id)).size).toBe(all.length);
    for (const c of all) {
      expect(Object.keys(c).filter((k) => !allowed[c.platform]?.includes(k))).toEqual([]);
      expect(c.unique_id).toMatch(/^[a-zA-Z0-9_-]+$/);
    }
    expect(all.filter((c) => c.platform === 'binary_sensor')).toHaveLength(1);
    expect(discoveryPayload('partwall', { appName: 'P', publicUrl: '' }).device).not.toHaveProperty('configuration_url');
  });

  it('sends one update for a burst', async () => {
    const b = await broker();
    const { ctx, service } = context();
    const ha = await listener(b);
    const r = await service.createPart({ name: 'M3 nut', quantity: 100 }, you);
    await start(b, ctx);
    await until(() => ha.last('partwall/summary'));
    await sleep(100);
    const before = ha.count('partwall/summary');
    for (let i = 0; i < 30; i++) await service.usePart(r.id, { quantity: 1 }, you);
    await until(() => ha.last('partwall/summary').available === 70);
    await sleep(600);
    expect(ha.count('partwall/summary') - before).toBeLessThanOrEqual(2);
  });

  it('announces itself again when Home Assistant restarts', async () => {
    const b = await broker();
    const { ctx } = context();
    const ha = await listener(b);
    await start(b, ctx, { discoveryPrefix: 'custom' });
    await until(() => ha.last('custom/device/partwall/config'));
    await sleep(100);
    await ha.client.publishAsync('homeassistant/status', 'offline');
    await ha.client.publishAsync('homeassistant/status', 'online');
    await until(() => ha.count('custom/device/partwall/config') === 2 && ha.count('partwall/summary') === 2, 'second announcement');
  });

  it('reports offline by last will when it dies, and by itself when it stops', async () => {
    const b = await broker();
    const { ctx } = context();
    const c = await start(b, ctx);
    await until(() => c.status().state === 'ok');
    const ha = await listener(b, 'partwall/status');
    await until(() => ha.last('partwall/status') === 'online');
    await c.stop();
    await until(() => ha.last('partwall/status') === 'offline');
    await until(() => b.clients() === 1, 'socket closed');
    expect((await listener(b, 'partwall/status').then(async (l) => { await until(() => l.seen.length); return l.seen[0]; }))).toMatchObject({ body: 'offline', retain: true });

    const c2 = await start(b, ctx, { topic: 'second' });
    const ha2 = await listener(b, 'second/status');
    await until(() => ha2.last('second/status') === 'online');
    (c2 as any).client.options.reconnectPeriod = 0;
    (c2 as any).client.stream.destroy();
    await until(() => ha2.last('second/status') === 'offline', 'last will');
  });

  it('survives a broker outage and catches up', async () => {
    const first = await broker();
    const { ctx, service } = context();
    const c = await start(first, ctx, { events: true, retryMs: 400 });
    await until(() => c.status().state === 'ok');
    await first.close();
    await until(() => c.status().state === 'error');
    const p = await service.createPart({ name: 'Relay', quantity: 4 }, you);
    await service.usePart(p.id, {}, claude);
    const second = await broker({ port: first.port });
    const ha = await listener(second);
    await until(() => ha.last('partwall/summary')?.available === 3, 'state after the outage');
    expect(ha.last('partwall/status')).toBe('online');
    expect(ha.seen.filter((m) => m.topic === 'partwall/events').map((m) => JSON.parse(m.body).type)).toEqual(['part.created', 'movement', 'movement']);
    expect(c.status()).toEqual({ state: 'ok' });
  });

  it('starts at once without a broker, and connects when one appears', async () => {
    const gone = await startBroker(); await gone.close();
    const { ctx, logs } = context();
    const t = Date.now();
    const c = await start(gone, ctx);
    expect(Date.now() - t).toBeLessThan(500);
    await until(() => c.status().state === 'error');
    expect(c.status().detail).toMatch(/Nothing is listening at 127\.0\.0\.1|Lost the connection/);
    await sleep(400);
    expect(logs.length).toBeLessThanOrEqual(3);
    await broker({ port: gone.port });
    await until(() => c.status().state === 'ok', 'late connect');
  });

  it('says so when the login is wrong, and keeps trying', async () => {
    const b = await broker({ password: 'right' });
    const { ctx } = context();
    const c = await start(b, ctx, { username: 'partwall', password: 'wrong' });
    await until(() => c.status().state === 'error');
    expect(c.status().detail).toMatch(/refused the login/);
    await expect((await mqtt.create({ url: b.url, username: 'partwall', password: 'wrong' }, ctx)).test()).rejects.toThrow(/refused the login/);
    const ha = await listener(b, 'partwall/test', { username: 'partwall', password: 'right' });
    const before = b.clients();
    await expect((await mqtt.create({ url: b.url, username: 'partwall', password: 'right' }, ctx)).test()).resolves.toMatch(/Connected to 127/);
    await until(() => ha.last('partwall/test') === 'Hello from Partwall');
    await until(() => b.clients() <= before);
  });

  it('publishes raw events only when asked, and clears discovery when it is switched off', async () => {
    const b = await broker();
    const { ctx, service } = context();
    const ha = await listener(b);
    const on = await start(b, ctx);
    await until(() => ha.last('homeassistant/device/partwall/config'));
    await service.createPart({ name: 'A', quantity: 1 }, you);
    await until(() => ha.last('partwall/summary')?.units === 1);
    expect(ha.count('partwall/events')).toBe(0);
    await on.stop();
    await start(b, ctx, { discovery: false, events: 'true' });
    await until(() => ha.seen.some((m) => m.topic === 'homeassistant/device/partwall/config' && m.body === ''));
    await service.createPart({ name: 'B', quantity: 1 }, claude);
    await until(() => ha.count('partwall/events') === 2);
    expect(ha.last('partwall/events')).toMatchObject({ type: 'movement', movement: { partName: 'B', actor: 'Claude' }, part: { available: 1 } });
  });

  it('explains bad settings', async () => {
    const { ctx } = context();
    await expect(mqtt.create({}, ctx)).rejects.toThrow(/needs "Broker address"/);
    await expect(mqtt.create({ url: 'http://x' }, ctx)).rejects.toThrow(/must start with mqtt/);
    await expect(mqtt.create({ url: 'mqtt://x', topic: 'a/#' }, ctx)).rejects.toThrow(/cannot be empty/);
  });
});
