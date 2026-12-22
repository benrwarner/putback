/** The hosted Worker running for real in the local Workers runtime, with its Durable Objects, D1 and R2. */
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unstable_dev, type Unstable_DevWorker } from 'wrangler';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const state = mkdtempSync(join(tmpdir(), 'putback-cloud-'));
const token = () => `pbk_${randomBytes(32).toString('base64url')}`;
const ann = token(), bob = token(), lapsed = token(), small = token(), gone = token(), cookie = randomBytes(32).toString('base64url');
let worker: Unstable_DevWorker;

const wrangler = (...args: string[]) => execFileSync('npx', ['wrangler', ...args, '--env', 'test', '--local', '--persist-to', state], { cwd: root, stdio: 'pipe', env: { ...process.env, CI: '1' } });

beforeAll(async () => {
  wrangler('d1', 'migrations', 'apply', 'DB');
  const account = (id: string, t: string, status: string) => `
    INSERT INTO accounts (id, email, created_at) VALUES ('${id}', '${id}@example.com', 0);
    INSERT INTO tokens (id, account_id, name, hash, created_at) VALUES ('${id}', '${id}', 'test', '${createHash('sha256').update(t).digest('base64url')}', 0);
    INSERT INTO subscriptions (id, account_id, plan, status, synced_at) VALUES ('${id}', '${id}', 'cloud', '${status}', 0);`;
  const seed = join(state, 'seed.sql');
  const session = `INSERT INTO sessions (hash, account_id, created_at, expires_at) VALUES ('${createHash('sha256').update(cookie).digest('base64url')}', 'ann', 0, ${Date.now() + 3600_000});`;
  writeFileSync(seed, account('ann', ann, 'active') + account('bob', bob, 'past_due') + account('lapsed', lapsed, 'canceled') + account('small', small, 'active') + account('gone', gone, 'active') + session);
  wrangler('d1', 'execute', 'DB', `--file=${seed}`);
  worker = await unstable_dev(join(root, 'test/worker.ts'), { config: join(root, 'wrangler.jsonc'), env: 'test', persistTo: state, local: true, vars: { FILE_LIMIT_MB: '1' }, experimental: { disableExperimentalWarning: true } });
});
afterAll(async () => { await worker?.stop(); rmSync(state, { recursive: true, force: true }); });

type Json = Record<string, any>;
const call = async (who: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const raw = body instanceof Uint8Array;
  const r = await worker.fetch(path, { method, headers: { authorization: `Bearer ${who}`, ...(body !== undefined && !raw && { 'content-type': 'application/json' }), ...headers }, ...(body !== undefined && { body: raw ? body : JSON.stringify(body) }) });
  const bytes = new Uint8Array(await r.arrayBuffer());
  const json = r.headers.get('content-type')?.includes('json') ? (JSON.parse(new TextDecoder().decode(bytes)) as Json) : {};
  return { status: r.status, json, bytes };
};
const tool = async (who: string, name: string, args: Json) =>
  (await call(who, 'POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, { accept: 'application/json, text/event-stream' })).json['result'] as Json;
const PNG = (size: number) => { const d = new Uint8Array(size); d.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); return d; };

describe('who gets in', () => {
  it('refuses a missing or unknown token', async () => {
    expect((await worker.fetch('/api/v1/parts')).status).toBe(401);
    expect((await call(token(), 'GET', '/api/v1/parts')).status).toBe(401);
    expect((await call(token(), 'POST', '/mcp', {})).status).toBe(401);
  });
  it('tells an app where to sign in', async () => {
    const r = await worker.fetch('/mcp', { method: 'POST' });
    const pointer = /resource_metadata="([^"]+)"/.exec(r.headers.get('www-authenticate') ?? '')![1]!;
    const about = (await (await worker.fetch(new URL(pointer).pathname)).json()) as Json;
    // The local runtime may name the host differently on each request, so only the path is compared
    expect(new URL(about['resource'] as string).pathname).toBe('/mcp');
    expect(about['authorization_servers']).toEqual(['https://cloud.putback.space']);
  });
  it('ignores an account named by the caller', async () => {
    await call(ann, 'POST', '/api/v1/parts', { name: 'Ann only', quantity: 1 });
    const r = await call(bob, 'GET', '/api/v1/parts', undefined, { 'x-pb-account': 'ann', 'x-pb-entitled': '1' });
    expect(r.json['parts']).toEqual([]);
  });
});

describe('a signed-in browser', () => {
  const browse = (path: string, init: { method?: string; origin?: string; body?: unknown } = {}) =>
    worker.fetch(path, { method: init.method ?? 'GET', headers: { cookie: `__Host-pb=${cookie}`, ...(init.origin && { origin: init.origin }), ...(init.body !== undefined && { 'content-type': 'application/json' }) }, ...(init.body !== undefined && { body: JSON.stringify(init.body) }) });
  // The address as the Worker sees it, which in the local runtime is not the one dialled
  let origin = '';
  const here = () => origin;
  beforeAll(async () => { origin = new URL(/resource_metadata="([^"]+)"/.exec((await worker.fetch('/mcp', { method: 'POST' })).headers.get('www-authenticate')!)![1]!).origin; });

  it('is offered a sign-in until it has one', async () => {
    expect(await (await worker.fetch('/api/v1/app')).json()).toMatchObject({ hosted: true, authed: false });
    expect(await (await browse('/api/v1/app')).json()).toMatchObject({ hosted: true, authed: true, writable: true });
  });
  it('reads its own inventory, and changes it only from this address', async () => {
    expect((await browse('/api/v1/parts')).status).toBe(200);
    const part = { name: 'From the browser', quantity: 1 };
    for (const origin of [undefined, 'https://elsewhere.example']) expect((await browse('/api/v1/parts', { method: 'POST', origin, body: part })).status).toBe(403);
    expect((await browse('/api/v1/parts', { method: 'POST', origin: here(), body: part })).status).toBe(201);
  });
  it('makes and revokes tokens, which a token itself cannot', async () => {
    const made = (await (await browse('/api/v1/account/tokens', { method: 'POST', origin: here(), body: { name: 'Workshop' } })).json()) as Json;
    expect((await call(made['token'], 'GET', '/api/v1/parts')).status).toBe(200);
    expect((await call(made['token'], 'GET', '/api/v1/account')).status).toBe(404);
    const about = (await (await browse('/api/v1/account')).json()) as Json;
    expect(about).toMatchObject({ email: 'ann@example.com', entitled: true });
    const id = about['connections'].find((c: Json) => c['name'] === 'Workshop').id;
    expect((await browse(`/api/v1/account/tokens/${id}`, { method: 'DELETE', origin: here() })).status).toBe(204);
    expect((await call(made['token'], 'GET', '/api/v1/parts')).status).toBe(401);
  });
  it('does not open the agent tools with a cookie', async () => {
    expect((await browse('/mcp', { method: 'POST', origin: here(), body: {} })).status).toBe(401);
  });
  it('gets the page at the app’s addresses only, so an agent probing for others is told there is nothing', async () => {
    for (const path of ['/', '/wall', '/projects/abc', '/account/agents']) expect((await worker.fetch(path)).headers.get('content-security-policy'), path).toContain("default-src 'self'");
    for (const path of ['/register', '/token', '/.well-known/openid-configuration', '/assets/missing.js', '/mcp/sse']) expect((await worker.fetch(path)).status, path).toBe(404);
  });
});

describe('inventory', () => {
  let id = '';
  it('keeps stock with the same rules as at home, and rolls back a refused change', async () => {
    id = (await call(ann, 'POST', '/api/v1/parts', { name: 'ESP32', quantity: 5, shelf: '2', bucket: '14' })).json['id'];
    expect((await call(ann, 'POST', `/api/v1/parts/${id}/use`, { quantity: 2 })).status).toBe(200);
    expect((await call(ann, 'POST', `/api/v1/parts/${id}/use`, { quantity: 99 })).status).toBe(409);
    const p = (await call(ann, 'GET', `/api/v1/parts/${id}`)).json;
    expect([p['quantity'], p['available'], p['inUse']]).toEqual([5, 3, 2]);
  });
  it('answers an agent over MCP', async () => {
    const list = await call(ann, 'POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { accept: 'application/json, text/event-stream' });
    expect(list.json['result'].tools.map((t: Json) => t['name'])).toEqual(expect.arrayContaining(['find_parts', 'use_part', 'add_part']));
    const used = await tool(ann, 'use_part', { part: 'ESP32', quantity: 1 });
    expect(used['isError']).toBeFalsy();
    expect((await call(ann, 'GET', `/api/v1/parts/${id}`)).json['available']).toBe(2);
  });
  it('tells an open wall about a change', async () => {
    const address = `http://${worker.address}:${worker.port}/api/v1/live`;
    // Node's WebSocket takes headers as a second argument, which the standard type does not know about
    const ws = new (WebSocket as unknown as new (u: string, o: object) => WebSocket)(address.replace('http', 'ws'), { headers: { authorization: `Bearer ${ann}` } });
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    const heard = new Promise<string>((ok) => { ws.onmessage = (m) => ok(String(m.data)); });
    await call(ann, 'POST', `/api/v1/parts/${id}/return`, { quantity: 1 });
    expect(await heard).toContain('"type"');
    ws.close();
  });
  it('takes a whole inventory from home and gives it back', async () => {
    const at = new Date().toISOString();
    const parts = Array.from({ length: 450 }, (_, i) => ({ id: `p${i}`, name: `Part ${i}`, category: 'other', partNumber: '', manufacturer: '', description: '', package: '', specs: [], notes: '', datasheetUrl: '', quantity: 1, lowAt: 0, shelf: '', bucket: '', icon: null, imageKey: null, model: null, catalog: null, createdAt: at, updatedAt: at }));
    const movements = parts.map((p, i) => ({ id: `m${i}`, at, kind: 'added', partId: p.id, partName: p.name, projectId: null, projectName: null, quantity: 1, actor: 'You', note: '' }));
    const snapshot = { format: 'putback', version: 1, exportedAt: at, parts, projects: [], allocations: [], movements };
    expect((await call(bob, 'POST', '/api/v1/restore', snapshot)).json).toEqual({ parts: 450, projects: 0 });
    const out = (await call(bob, 'GET', '/api/v1/export.json')).json;
    expect([out['parts'].length, out['movements'].length]).toEqual([450, 450]);
  });
});

describe('a plan that has ended', () => {
  it('can look and export but not change, by the API or an agent', async () => {
    expect((await call(lapsed, 'GET', '/api/v1/app')).json['writable']).toBe(false);
    expect((await call(lapsed, 'GET', '/api/v1/parts')).status).toBe(200);
    expect((await call(lapsed, 'GET', '/api/v1/export.json')).status).toBe(200);
    const add = await call(lapsed, 'POST', '/api/v1/parts', { name: 'x', quantity: 1 });
    expect([add.status, add.json['error'].message]).toEqual([403, expect.stringContaining('read-only')]);
    const agent = await tool(lapsed, 'add_part', { name: 'x', quantity: 1 });
    expect(agent['isError']).toBe(true);
    expect(agent['content'][0].text).toContain('read-only');
    expect((await call(lapsed, 'GET', '/api/v1/parts')).json['parts']).toEqual([]);
  });
});

describe('photos', () => {
  it('keeps them per account, up to the limit', async () => {
    const id = (await call(small, 'POST', '/api/v1/parts', { name: 'LED', quantity: 1 })).json['id'];
    const put = (size: number) => call(small, 'PUT', `/api/v1/parts/${id}/image`, PNG(size), { 'content-type': 'image/png' });
    const first = await put(700_000);
    expect(first.status).toBe(200);
    const key = first.json['imageKey'];
    expect((await call(small, 'GET', `/api/v1/files/${key}`)).bytes.length).toBe(700_000);
    expect((await call(ann, 'GET', `/api/v1/files/${key}`)).status).toBe(404);

    const second = await put(700_000);
    expect([second.status, second.json['error'].message]).toEqual([400, expect.stringContaining('limit')]);
    expect((await call(small, 'DELETE', `/api/v1/parts/${id}/image`)).status).toBe(200);
    expect((await call(small, 'GET', `/api/v1/files/${key}`)).status).toBe(404);
    expect((await put(700_000)).status).toBe(200);
  });
});

describe('moving files over', () => {
  it('takes each file under the name the restored inventory gives it, and no other', async () => {
    const at = new Date().toISOString(), key = 'images/from-home.png';
    const part = { id: 'h1', name: 'Home part', category: 'other', partNumber: '', manufacturer: '', description: '', package: '', specs: [], notes: '', datasheetUrl: '', quantity: 1, lowAt: 0, shelf: '', bucket: '', icon: null, imageKey: key, model: null, catalog: null, createdAt: at, updatedAt: at };
    const put = (who: string, name: string) => call(who, 'PUT', `/api/v1/files/${name}`, PNG(1000), { 'content-type': 'image/png' });
    expect((await put(ann, key)).status).toBe(404);
    await call(ann, 'POST', '/api/v1/restore', { format: 'putback', version: 1, exportedAt: at, parts: [part], projects: [], allocations: [], movements: [] });
    expect((await put(ann, 'images/other.png')).status).toBe(404);
    expect((await put(lapsed, key)).status).toBe(403);
    expect((await put(ann, key)).status).toBe(204);
    expect((await call(ann, 'GET', `/api/v1/files/${key}`)).bytes.length).toBe(1000);
  });
});

describe('a deleted account', () => {
  it('loses its inventory and files, and nobody else does', async () => {
    const part = (await call(gone, 'POST', '/api/v1/parts', { name: 'Erase me', quantity: 1 })).json['id'];
    expect((await call(gone, 'PUT', `/api/v1/parts/${part}/image`, PNG(64), { 'content-type': 'image/png' })).status).toBeLessThan(300);
    const key = (await call(gone, 'GET', `/api/v1/parts/${part}`)).json['imageKey'] as string;
    expect((await call(gone, 'GET', `/api/v1/files/${key}`)).status).toBe(200);
    await call(ann, 'POST', '/api/v1/parts', { name: 'Keep me', quantity: 1 });

    expect((await worker.fetch('/__purge/gone')).status).toBe(204);
    // The token is billing's to revoke; here it still opens what is now an empty inventory
    expect((await call(gone, 'GET', '/api/v1/parts')).json['parts']).toEqual([]);
    expect((await call(gone, 'GET', `/api/v1/files/${key}`)).status).toBe(404);
    expect(JSON.stringify((await call(ann, 'GET', '/api/v1/parts')).json)).toContain('Keep me');
    expect((await worker.fetch('/__purge/gone')).status).toBe(204);
  });
  it('refuses an id that could reach further', async () => {
    expect((await worker.fetch('/__purge/')).status).toBe(500);
  });
});
