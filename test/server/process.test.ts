/** The real program with the real modules, as a separate process. */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PNG, tempDir } from './helpers.js';

const PORT = 8502, base = `http://127.0.0.1:${PORT}`, root = new URL('../../', import.meta.url).pathname;
const running: ChildProcess[] = [];
afterEach(async () => { for (const p of running.splice(0)) if (p.exitCode === null) { p.kill('SIGKILL'); await new Promise((r) => p.once('exit', r)); } });
const envFor = (dir: string, env: Record<string, string>) => ({ PATH: process.env.PATH!, HOME: dir, PARTWALL_DATA_DIR: dir, PARTWALL_PORT: String(PORT), PARTWALL_HOST: '127.0.0.1', ...env });

/** Starts the server; `imports()` lists every file and package it has loaded so far. */
async function start(dir: string, env: Record<string, string> = {}, want = 200) {
  const seen = join(dir, 'imports.log'), hook = join(dir, 'hook.mjs');
  writeFileSync(hook, `import { registerHooks } from 'node:module'; import { appendFileSync } from 'node:fs';
    registerHooks({ load(url, ctx, next) { appendFileSync(${JSON.stringify(seen)}, url + '\\n'); return next(url, ctx); } });`);
  const p = spawn(process.execPath, ['--import', 'tsx', '--import', hook, 'src/cli.ts', 'serve'], { cwd: root, env: envFor(dir, env), stdio: ['ignore', 'pipe', 'pipe'] });
  running.push(p);
  let log = ''; p.stderr!.on('data', (d) => { log += d; }); p.stdout!.on('data', (d) => { log += d; });
  for (let i = 0; i < 200; i++) { try { if ((await fetch(`${base}/healthz`)).status === want) break; } catch { /* starting */ } if (p.exitCode !== null) throw new Error(log); await new Promise((r) => setTimeout(r, 100)); }
  const stop = async () => { const t = Date.now(); p.kill('SIGTERM'); const code = await new Promise((r) => p.once('exit', r)); return { code, ms: Date.now() - t }; };
  return { p, stop, log: () => log, imports: () => readFileSync(seen, 'utf8') };
}
const post = (path: string, body: unknown = {}) => fetch(`${base}/api/v1${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const cli = (dir: string, args: string[], env: Record<string, string> = {}, input?: string) => { const r = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', ...args], { cwd: root, env: envFor(dir, env), encoding: 'utf8', input: input ?? '' }); return { code: r.status, out: r.stdout, err: r.stderr }; };

const FOREIGN = /src\/(catalog|models|integrations|mcp|blobs)\/|node_modules\/(@modelcontextprotocol|mqtt|@aws-sdk|pg|mysql2|@libsql|occt-import-js|three)\//;

describe('the real server', () => {
  it('with everything off, loads only the inventory; stops cleanly on SIGTERM', async () => {
    const dir = tempDir(), s = await start(dir, { PARTWALL_PRESET: 'light' });
    expect((await post('/sample')).status).toBe(201);
    const { parts } = await (await fetch(`${base}/api/v1/parts?status=available`)).json() as { parts: { id: string }[] };
    expect((await post(`/parts/${parts[0]!.id}/use`, { quantity: 1 })).status).toBe(200);
    for (const p of ['/api/v1/events', '/api/v1/lookup?id=C25804', '/api/v1/library', '/api/v1/files/images/a.png', '/metrics']) expect([403, 404]).toContain((await fetch(base + p)).status);
    const files = s.imports().split('\n');
    expect(files.some((f) => f.includes('src/storage/sqlite'))).toBe(true); // the hook does see things
    expect(files.filter((f) => FOREIGN.test(f))).toEqual([]);

    // agent access is on in "light" but its code only arrives with the first agent
    const r = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } }) });
    expect(r.status).toBe(200); expect(s.imports()).toContain('src/mcp/');

    const { code, ms } = await s.stop();
    expect(code).toBe(0); expect(ms).toBeLessThan(4000);
    // and everything is still there after a restart
    const again = await start(dir, { PARTWALL_PRESET: 'light' });
    expect(((await (await fetch(`${base}/api/v1/summary`)).json()) as { partTypes: number }).partTypes).toBe(parts.length ? 46 : 0);
    await again.stop();
  }, 60_000);

  it('with everything on: photos, live updates over the wire and a prompt stop with a page open', async () => {
    const dir = tempDir(), s = await start(dir, { PARTWALL_PRESET: 'full', PARTWALL_CATALOG_LCSC_ENABLED: 'false' });
    const part = await (await post('/parts', { name: 'Servo', quantity: 4 })).json() as { id: string };
    const events = await fetch(`${base}/api/v1/events`), reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();
    await post(`/parts/${part.id}/use`, { quantity: 1 });
    let text = ''; while (!text.includes('"kind":"used"')) text += (await reader.read()).value ?? '';
    expect((await fetch(`${base}/metrics`)).status).toBe(200);
    expect(((await (await fetch(`${base}/api/v1/library`)).json()) as { installed: boolean }).installed).toBe(false);
    const setup = await (await fetch(`${base}/api/v1/setup`)).json() as Record<string, { id: string }[]>;
    expect(setup.catalogs!.map((c) => c.id)).toEqual(['library', 'lcsc', 'mouser', 'digikey']); expect(setup.connections!.map((c) => c.id)).toEqual(['mqtt', 'webhook', 'ntfy', 'gotify', 'discord']);
    expect(setup.stores!.map((c) => c.id)).toEqual(['sqlite', 'json', 'postgres', 'mysql', 'libsql']); expect(setup.files!.map((c) => c.id)).toEqual(['disk', 's3', 'webdav']);
    const { code, ms } = await s.stop(); expect(code).toBe(0); expect(ms).toBeLessThan(4000);
  }, 60_000);

  it('looks up, adds, lets an agent use it and moves to another store, all with the real modules', async () => {
    const dir = tempDir(); mkdirSync(join(dir, 'library')); writeFileSync(join(dir, 'library', 'mine.csv'), 'id,name,category,package\nBIN-7,Brass standoff,fastener,M3x10\n');
    const s = await start(dir, { PARTWALL_PRESET: 'full', PARTWALL_CATALOG_LCSC_ENABLED: 'false' });
    const found = await (await fetch(`${base}/api/v1/lookup/search?q=standoff`)).json() as { results: object[] };
    expect(found.results).toHaveLength(1);
    const part = await (await post('/lookup/add', { part: found.results[0], quantity: 20, shelf: '4', bucket: '2' })).json() as { id: string };
    const agent = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'x-partwall-actor': 'Claude' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'use_part', arguments: { part: 'Brass standoff', quantity: 3 } } }) });
    expect(await agent.text()).toContain('17');
    const png = Buffer.concat([PNG, Buffer.alloc(100)]);
    expect((await fetch(`${base}/api/v1/parts/${part.id}/image`, { method: 'PUT', body: png })).status).toBe(200);
    const moved = await (await post('/setup/storage', { adapter: 'json', options: {}, copy: true })).json() as { copied: object };
    expect(moved.copied).toEqual({ parts: 1, projects: 0 });
    const after = await (await fetch(`${base}/api/v1/parts/${part.id}`)).json() as { inUse: number; imageKey: string; recent: { actor: string }[] };
    expect(after.inUse).toBe(3); expect(after.recent[0]!.actor).toBe('Claude');
    expect(Buffer.from(await (await fetch(`${base}/api/v1/files/${after.imageKey}`)).arrayBuffer()).equals(png)).toBe(true);
    expect(await (await fetch(`${base}/api/v1/lookup?id=bin-7`)).json()).toMatchObject({ results: [{ id: 'BIN-7' }], failures: [] });
    expect((await s.stop()).code).toBe(0);
  }, 60_000);

  it('stays up while its database is not there yet', async () => {
    const dir = tempDir(), s = await start(dir, { PARTWALL_DATABASE_URL: 'postgres://parts:sesame@127.0.0.1:1/parts' }, 503);
    const setup = await (await fetch(`${base}/api/v1/setup`)).text();
    expect(setup).toContain('Could not reach 127.0.0.1:1'); expect(setup).not.toContain('sesame'); expect(s.log()).not.toContain('sesame'); expect(s.log()).toContain('Trying again');
    expect(cli(dir, ['healthcheck']).code).toBe(1);
    expect(s.p.exitCode).toBeNull(); expect((await s.stop()).code).toBe(0);
  }, 60_000);
});

describe('the command line', () => {
  it('exports, restores, migrates and checks health', async () => {
    const dir = tempDir(), backup = join(dir, 'backup.json'), s = await start(dir);
    await post('/sample');
    expect(cli(dir, ['healthcheck']).code).toBe(0);
    expect(cli(dir, ['export', backup]).out).toContain('Saved 46 parts and 4 projects');
    expect(cli(dir, ['migrate', '--to', 'file:other.db']).err).toContain('Partwall is running');
    await s.stop();
    expect(cli(dir, ['healthcheck']).code).toBe(1);

    const fresh = tempDir();
    expect(cli(fresh, ['restore', backup]).out).toContain('Restored 46 parts');
    expect(cli(fresh, ['restore', backup]).err).toContain('Add --yes');
    expect(cli(fresh, ['restore', join(dir, 'config.json')]).code).toBe(1);
    const moved = cli(fresh, ['migrate', '--to', 'file:parts.json']);
    expect(moved.err).toBe(''); expect(moved.out).toContain('Copied 46 parts and 4 projects');
    expect(existsSync(join(fresh, 'parts.json'))).toBe(true); expect(existsSync(join(fresh, 'partwall.db'))).toBe(true);
    const csv = join(fresh, 'x.csv'); cli(fresh, ['export', csv]);
    expect(readFileSync(csv, 'utf8')).toContain('MG996R');
  }, 90_000);

  it('hashes tokens and explains itself', () => {
    const dir = tempDir();
    expect(cli(dir, ['hash-token'], {}, 'a-long-enough-token\n').out).toMatch(/^scrypt:[\w-]+:[\w-]+\n$/);
    expect(cli(dir, ['hash-token'], {}, '').out).toMatch(/Token .*\nscrypt:/);
    expect(cli(dir, ['--help']).out).toContain('partwall migrate');
    const bad = cli(dir, ['dance']); expect(bad.code).toBe(1); expect(bad.err).toContain('no "dance" command');
  }, 60_000);
});
