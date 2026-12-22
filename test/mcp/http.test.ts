import { spawn } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { mcpHandler } from '../../src/mcp/index.js';
import { call, seed, setup } from './helpers.js';

const PORT = 8503;
const URL_ = `http://127.0.0.1:${PORT}/mcp`;
const TOKEN = 'test-only';
const ENTRY = fileURLToPath(new URL('./bridge-entry.ts', import.meta.url));
let env: Awaited<ReturnType<typeof setup>>;
let s: Awaited<ReturnType<typeof seed>>;
let stop: () => Promise<void>;
const open: Client[] = [];

/** What the server layer does around the handler: check the token, pass on X-Partwall-Actor. */
async function start() {
  const handle = mcpHandler(env.deps);
  const server = serve({ port: PORT, hostname: '127.0.0.1', fetch: async (req: Request) => {
    if (!new URL(req.url).pathname.startsWith('/mcp')) return new Response('nope', { status: 404 });
    if (req.headers.get('authorization') !== `Bearer ${TOKEN}`) return Response.json({ error: { code: 'unauthorized' } }, { status: 401 });
    return handle(req, req.headers.get('x-partwall-actor') ?? undefined);
  } });
  await new Promise<void>((ok) => { if ((server.address() as AddressInfo | null)?.port) ok(); else server.once('listening', () => ok()); });
  stop = async () => {
    await new Promise<void>((ok) => { server.close(() => ok()); (server as unknown as { closeAllConnections(): void }).closeAllConnections(); });
    // The next server starts on the same port at once; let this process's fetch notice that its old sockets are gone
    await sleep(50);
  };
}
async function http(name = 'claude-code', headers: Record<string, string> = {}) {
  const c = new Client({ name, version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(URL_), { requestInit: { headers: { Authorization: `Bearer ${TOKEN}`, ...headers } } }));
  open.push(c);
  return c;
}
async function bridge(url = URL_, token = TOKEN) {
  const t = new StdioClientTransport({ command: process.execPath, args: ['--import', 'tsx', ENTRY], env: { ...process.env as Record<string, string>, BRIDGE_URL: url, BRIDGE_TOKEN: token }, stderr: 'pipe' });
  let err = '';
  t.stderr!.on('data', (d) => { err += d; });
  const c = new Client({ name: 'claude-ai', version: '1' });
  open.push(c);
  return { c, t, stderr: () => err };
}

beforeEach(async () => { env = await setup(); s = await seed(env.service); await start(); });
afterEach(async () => { await Promise.allSettled(open.splice(0).map((c) => c.close())); await stop(); });

it('works over HTTP and names the client on the wall', async () => {
  const r = await call(await http(), 'use_part', { part: 'ESP32s', quantity: 2, project: 'weather station' });
  expect(r.data.movement).toMatchObject({ actor: 'Claude Code', quantity: 2 });
  expect((await call(await http('my-thing', { 'X-Partwall-Actor': 'Bench tablet' }), 'use_part', { part: 'SG90' })).data.movement.actor).toBe('Bench tablet');
});

it('keeps working, with the right name, after the server restarts', async () => {
  const c = await http();
  await call(c, 'use_part', { part: 'SG90' });
  await stop();
  await start();
  expect((await call(c, 'return_part', { part: 'SG90' })).data.movement.actor).toBe('Claude Code');
});

it('answers clients that send no session or somebody else\'s', async () => {
  for (const session of [undefined, crypto.randomUUID()]) {
    const res = await fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(session && { 'mcp-session-id': session }) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'use_part', arguments: { part: 'SG90' } } }) });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { result: { structuredContent: { movement: { actor: string } } } }).result.structuredContent.movement.actor).toBe('Agent');
  }
});

it('sends newer clients back to initialize, refuses GET, accepts DELETE, and answers junk with an error', async () => {
  const h = { Authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  const modern = await fetch(URL_, { method: 'POST', headers: { ...h, 'mcp-protocol-version': '2026-07-28' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) });
  expect(modern.status).toBe(400);
  expect(((await modern.json()) as { error: { code: number } }).error.code).toBe(-32000); // a -3202x code would mean "modern server"
  expect((await fetch(URL_, { headers: h })).status).toBe(405);
  expect((await fetch(URL_, { method: 'DELETE', headers: h })).status).toBe(204);
  expect((await fetch(URL_, { method: 'POST', headers: h, body: '{' })).status).toBe(400);
  expect((await fetch(URL_, { method: 'POST', headers: h, body: JSON.stringify({ a: 'x'.repeat(1_100_000) }) })).status).toBe(413);
});

it('follows the feature switches between requests', async () => {
  const c = await http();
  expect((await c.listTools()).tools).toHaveLength(18);
  env.features.lookup = false;
  expect((await c.listTools()).tools).toHaveLength(16);
});

it('never hands out more than there is when agents work at the same time', async () => {
  const clients = await Promise.all(['a-one', 'b-two', 'c-three'].map((n) => http(n)));
  const rs = await Promise.all(Array.from({ length: 24 }, (_, i) => call(clients[i % 3]!, 'use_part', { part: 'ESP32', project: i % 2 ? 'robot' : 'weather' })));
  expect(rs.filter((r) => !r.isError)).toHaveLength(5);
  expect(rs.filter((r) => r.isError).every((r) => r.text.includes('available'))).toBe(true);
  expect(await env.service.getPart(s.parts.esp.id)).toMatchObject({ available: 0, inUse: 5, quantity: 5 });
});

it('bridges stdio to HTTP, also across a restart', async () => {
  const { c, t, stderr } = await bridge(`http://127.0.0.1:${PORT}`);
  await c.connect(t);
  expect((await c.listTools()).tools).toHaveLength(18);
  expect((await call(c, 'use_part', { part: 'SG90' })).data.movement.actor).toBe('Claude');
  await stop();
  await expect(call(c, 'find_parts')).rejects.toThrow(/Could not reach Partwall .*ECONNREFUSED/);
  await start();
  expect((await call(c, 'return_part', { part: 'SG90' })).isError).toBe(false);
  expect(stderr()).toContain('connected to');
}, 30_000);

it('bridge explains a wrong token, a wrong address and a server that is away', async () => {
  const wrong = await bridge(URL_, 'nope');
  await expect(wrong.c.connect(wrong.t)).rejects.toThrow('did not accept the token');
  const path = await bridge(`http://127.0.0.1:${PORT}/elsewhere`);
  await expect(path.c.connect(path.t)).rejects.toThrow('no MCP endpoint');
  const away = await bridge('http://127.0.0.1:1/mcp');
  await expect(away.c.connect(away.t)).rejects.toThrow('Could not reach Partwall');
  expect(away.stderr()).toContain('Could not reach Partwall');
}, 30_000);

it('bridge finishes the last request when stdin closes, prints only protocol to stdout, and exits', async () => {
  const p = spawn(process.execPath, ['--import', 'tsx', ENTRY], { env: { ...process.env, BRIDGE_URL: URL_, BRIDGE_TOKEN: TOKEN } });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stdin.end(`not json\n${JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'find_parts', arguments: { query: 'servo' } } })}\n`);
  expect(await new Promise((ok) => p.once('close', ok))).toBe(0);
  const lines = out.trim().split('\n').map((l) => JSON.parse(l) as { id: number });
  expect(lines.map((l) => l.id)).toEqual([7]);
}, 30_000);
