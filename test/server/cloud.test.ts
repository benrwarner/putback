/** Cloud mode against a stand-in for putback cloud: a second putback, plus the live socket the real one has. */
import { createServer, type Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { boot, fakes } from './helpers.js';

const TOKEN = 'pbk_test-token';
const until = async (ok: () => boolean | Promise<boolean>) => { for (let i = 0; i < 300 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 10)); expect(await ok()).toBe(true); };

async function fakeCloud() {
  // The stand-in needs the real agent tools, not the test double
  const f = fakes();
  f.modules.mcp = () => import('../../src/mcp/index.js');
  const there = await boot({}, f);
  const sockets = new Set<Duplex>();
  const seen: string[] = [];
  const server: Server = createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${TOKEN}`) { res.writeHead(401).end(); return; }
    seen.push(`${req.method} ${req.url}`);
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([k, v]) => typeof v === 'string' && !['host', 'authorization', 'connection', 'content-length'].includes(k))) as Record<string, string>;
    const r = await there.app.request(req.url!, { method: req.method!, headers: { ...headers, host: 'localhost' }, ...(chunks.length && { body: Buffer.concat(chunks) }) });
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  });
  const frame = (text: string) => { const d = Buffer.from(text); return Buffer.concat([d.length < 126 ? Buffer.from([0x81, d.length]) : Buffer.from([0x81, 126, d.length >> 8, d.length & 255]), d]); };
  server.on('upgrade', (req, socket) => {
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sockets.add(socket);
    socket.on('error', () => {}).on('close', () => sockets.delete(socket));
  });
  there.rt.service.on((e) => { for (const s of sockets) s.write(frame(JSON.stringify(e))); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const down = async () => { for (const s of sockets) s.destroy(); server.closeAllConnections(); await new Promise((ok) => server.close(ok)); };
  return { there, url, down, seen };
}

let cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => { for (const f of cleanup.reverse()) await f(); cleanup = []; });

async function both() {
  const cloud = await fakeCloud(), home = await boot();
  cleanup.push(() => cloud.down(), () => home.rt.stop());
  await home.part({ name: 'Home only', quantity: 1 });
  await cloud.there.part({ name: 'Cloud part', quantity: 5 });
  return { cloud, home };
}
const names = async (call: (m: string, p: string) => Promise<{ json: any }>) => (await call('GET', '/parts')).json.parts.map((p: any) => p.name);

describe('cloud mode', () => {
  it('shows the cloud inventory, sends changes there, and hears about changes made elsewhere', async () => {
    const { cloud, home } = await both();
    const r = await home.call('POST', '/setup/cloud', { url: cloud.url, token: TOKEN });
    expect(r.status).toBe(200);
    expect(r.json.config.cloud.url).toBe(cloud.url);
    expect(JSON.stringify(r.json)).not.toContain(TOKEN);
    await until(() => home.rt.cloud!.online);
    expect(await names(home.call)).toEqual(['Cloud part']);

    const id = (await home.call('GET', '/parts')).json.parts[0].id;
    expect((await home.call('POST', `/parts/${id}/use`, { quantity: 2 })).status).toBe(200);
    expect((await cloud.there.call('GET', `/parts/${id}`)).json.available).toBe(3);
    expect((await home.call('GET', `/parts/${id}`)).json.available).toBe(3);

    const events: string[] = [];
    home.rt.service.on((e) => events.push(e.type));
    await cloud.there.call('POST', `/parts/${id}/use`, { quantity: 1 });
    await until(async () => (await home.call('GET', `/parts/${id}`)).json.available === 2);
    await until(() => events.includes('movement'));
  });

  it('shows the last copy and takes no changes without a connection, and leaves the home inventory alone', async () => {
    const { cloud, home } = await both();
    await home.call('POST', '/setup/cloud', { url: cloud.url, token: TOKEN });
    await until(() => home.rt.cloud!.online);
    await cloud.down();
    await until(() => !home.rt.cloud!.online);
    expect(await names(home.call)).toEqual(['Cloud part']);
    const add = await home.call('POST', '/parts', { name: 'x', quantity: 1 });
    expect([add.status, add.json.error.message]).toEqual([503, expect.stringContaining('last copy')]);
    expect((await home.raw('GET', '/healthz')).status).toBe(200);
    await expect(home.rt.service.createPart({ name: 'y', quantity: 1 }, { actor: 'a' })).rejects.toThrow(/putback cloud/);

    expect((await home.call('DELETE', '/setup/cloud')).status).toBe(200);
    expect(await names(home.call)).toEqual(['Home only']);
  });

  it('changes nothing when the token or address is wrong', async () => {
    const { cloud, home } = await both();
    const bad = await home.call('POST', '/setup/cloud', { url: cloud.url, token: 'pbk_wrong-token' });
    expect([bad.status, bad.json.error.message]).toEqual([503, expect.stringContaining('token')]);
    expect((await home.call('POST', '/setup/cloud', { url: 'http://example.com', token: TOKEN })).status).toBe(400);
    expect(await names(home.call)).toEqual(['Home only']);
    expect(home.rt.config.cloud).toBeUndefined();
  });

  it('sends an agent’s tools to the cloud', async () => {
    const { cloud, home } = await both();
    await home.call('POST', '/setup/cloud', { url: cloud.url, token: TOKEN });
    const res = await home.app.request('/mcp', { method: 'POST', headers: { host: 'localhost', 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'use_part', arguments: { part: 'Cloud part', quantity: 1 } } }) });
    expect(res.status).toBe(200);
    expect(cloud.seen).toContain('POST /mcp');
    expect((await home.call('GET', '/parts')).json.parts[0].available).toBe(4);
  });
});
