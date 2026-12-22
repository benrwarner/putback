import { createServer, type IncomingHttpHeaders, type Server, type ServerResponse } from 'node:http';
import { createServer as createTcp, type AddressInfo, type Server as TcpServer, type Socket } from 'node:net';
import { pathToFileURL } from 'node:url';
import type { ConnectionContext } from '../../src/core/adapters.js';
import { InventoryService } from '../../src/core/service.js';
import { MemoryStore } from '../../src/storage/memory.js';

export const you = { actor: 'You' }, claude = { actor: 'Claude' };

export function context(over: Partial<ConnectionContext> = {}) {
  const logs: string[] = [];
  const keep = (m: string) => { logs.push(m); };
  const ctx: ConnectionContext = {
    service: new InventoryService(new MemoryStore()), publicUrl: 'http://192.168.1.20:8480', appName: 'Partwall', dataDir: '/nonexistent',
    log: { info: keep, warn: keep, error: keep }, ...over,
  };
  return { ctx, logs, service: ctx.service };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until<T>(get: () => T | undefined | null | false, what = 'condition', ms = 6000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(10)) { const v = get(); if (v) return v; }
  throw new Error(`Timed out waiting for ${what}`);
}

export interface Hit { method: string; url: URL; headers: IncomingHttpHeaders; body: string; json: any; at: number }
export class FakeApp {
  hits: Hit[] = [];
  port = 0;
  private server: Server | null = null;
  constructor(public answer: (hit: Hit, res: ServerResponse) => void = (_h, res) => { res.end('{}'); }) {}
  get url() { return `http://127.0.0.1:${this.port}`; }
  async up() {
    this.server = createServer(async (req, res) => {
      let body = '';
      for await (const c of req) body += c;
      const hit: Hit = { method: req.method!, url: new URL(req.url!, this.url), headers: req.headers, body, json: undefined, at: Date.now() };
      try { hit.json = JSON.parse(body); } catch { /* not JSON */ }
      this.hits.push(hit);
      this.answer(hit, res);
    });
    await new Promise<void>((r) => this.server!.listen(this.port, '127.0.0.1', r));
    this.port = (this.server.address() as AddressInfo).port;
    return this;
  }
  async down() {
    const s = this.server; this.server = null;
    if (!s) return;
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
}
export const reply = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

/* ---------- MQTT ---------- */

export interface Broker { port: number; url: string; clients(): number; drop(): void; close(): Promise<void> }

/**
 * A broker on a real TCP port. By default a small one built on mqtt-packet (the parser mqtt.js itself uses).
 * Set PARTWALL_TEST_AEDES to the entry file of an installed `aedes` to run the same tests against that instead.
 */
export async function startBroker(o: { port?: number; password?: string } = {}): Promise<Broker> {
  const sockets = new Set<Socket>();
  const allowed = (user: unknown, pass: unknown) => !o.password || (user === 'partwall' && String(pass) === o.password);
  let onSocket: (s: Socket) => void;
  let end = async () => {};
  if (process.env.PARTWALL_TEST_AEDES) {
    const { Aedes } = await import(pathToFileURL(process.env.PARTWALL_TEST_AEDES).href);
    const aedes = await Aedes.createBroker({
      authenticate: (_c: unknown, user: string, pass: Buffer, done: (e: Error | null, ok: boolean) => void) => done(allowed(user, pass) ? null : Object.assign(new Error('no'), { returnCode: 5 }), allowed(user, pass)),
    });
    onSocket = aedes.handle;
    end = () => new Promise((r) => aedes.close(() => r()));
  } else onSocket = await tinyBroker(allowed);

  const server: TcpServer = createTcp((s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); s.on('error', () => {}); onSocket(s); });
  await new Promise<void>((r) => server.listen(o.port ?? 0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  const drop = () => { for (const s of sockets) s.destroy(); };
  return { port, url: `mqtt://127.0.0.1:${port}`, clients: () => sockets.size, drop, close: async () => { const closed = new Promise((r) => server.close(r)); drop(); await end(); await closed; } };
}

async function tinyBroker(allowed: (u: unknown, p: unknown) => boolean) {
  const { default: packets } = await import('mqtt-packet' as string);
  type Client = { socket: Socket; topics: string[]; will: any };
  const clients = new Set<Client>();
  const retained = new Map<string, Buffer>();
  const matches = (filter: string, topic: string) => new RegExp(`^${filter.split('/').map((p) => (p === '+' ? '[^/]+' : p === '#' ? '.*' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('/')}$`).test(topic);
  const send = (c: Client, p: object) => { if (!c.socket.destroyed) c.socket.write(packets.generate(p)); };
  const publish = (topic: string, payload: Buffer, retain: boolean) => {
    if (retain) { if (payload.length) retained.set(topic, payload); else retained.delete(topic); }
    for (const c of clients) if (c.topics.some((f) => matches(f, topic))) send(c, { cmd: 'publish', topic, payload, qos: 0, retain: false });
  };
  return (socket: Socket) => {
    const client: Client = { socket, topics: [], will: null };
    const parser = packets.parser();
    socket.on('data', (d) => parser.parse(d));
    socket.on('close', () => { clients.delete(client); if (client.will) publish(client.will.topic, Buffer.from(client.will.payload), client.will.retain); });
    parser.on('packet', (p: any) => {
      if (p.cmd === 'connect') {
        const ok = allowed(p.username, p.password);
        send(client, { cmd: 'connack', returnCode: ok ? 0 : 5, sessionPresent: false });
        if (!ok) { socket.end(); return; }
        client.will = p.will ?? null; clients.add(client);
      } else if (p.cmd === 'subscribe') {
        send(client, { cmd: 'suback', messageId: p.messageId, granted: p.subscriptions.map(() => 0) });
        for (const s of p.subscriptions) { client.topics.push(s.topic); for (const [t, payload] of retained) if (matches(s.topic, t)) send(client, { cmd: 'publish', topic: t, payload, qos: 0, retain: true }); }
      } else if (p.cmd === 'publish') {
        if (p.qos === 1) send(client, { cmd: 'puback', messageId: p.messageId });
        publish(p.topic, Buffer.from(p.payload), p.retain);
      } else if (p.cmd === 'pingreq') send(client, { cmd: 'pingresp' });
      else if (p.cmd === 'disconnect') { client.will = null; socket.end(); }
    });
  };
}
