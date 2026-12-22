import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fork } from 'node:child_process';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Options, Store } from '../../src/core/adapters.js';
import { InventoryService } from '../../src/core/service.js';
import type { Allocation, Movement, Part, Project } from '../../src/core/types.js';
import { copyStore, STORES } from '../../src/storage/index.js';
import { JsonStore } from '../../src/storage/json.js';
import { MemoryStore } from '../../src/storage/memory.js';
import { kinds, openStore, startPostgres, tempDir, type Kind } from './kinds.js';

const who = { actor: 'Test' };
const T = '2026-01-02T03:04:05.678Z';
const part = (over: Partial<Part> = {}): Part => ({
  id: randomUUID(), name: '10k resistor', category: 'resistor', partNumber: 'RC0603', manufacturer: "O'Yageo", description: 'Zürich "µ" 🔩 ?', package: '0603',
  specs: [{ label: 'Ω', value: '10k' }], notes: 'line one\nline two \\ %_', datasheetUrl: 'https://example.com/a?b=1', quantity: 100, lowAt: 10, shelf: '2', bucket: '14',
  icon: null, imageKey: 'images/a.jpg', model: { key: 'models/a.stl', format: 'stl', match: 'uploaded', source: 'You' }, catalog: { provider: 'lcsc', id: 'C25804' }, createdAt: T, updatedAt: T, ...over,
});
const project = (over: Partial<Project> = {}): Project => ({ id: randomUUID(), name: 'Weather station', description: 'd', status: 'active', imageKey: null, createdAt: T, updatedAt: T, ...over });
const alloc = (partId: string, projectId: string | null, quantity = 1): Allocation => ({ id: randomUUID(), partId, projectId, quantity, updatedAt: T });
const move = (partId: string, over: Partial<Movement> = {}): Movement => ({ id: randomUUID(), at: T, kind: 'used', partId, partName: 'x', projectId: null, projectName: null, quantity: 1, actor: 'You', note: '', ...over });
const dump = async (s: Store) => {
  const { exportedAt: _, ...d } = await new InventoryService(s).exportAll();
  const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
  return { ...d, parts: d.parts.sort(byId), projects: d.projects.sort(byId), allocations: d.allocations.sort(byId) }; // movements keep their order
};

const KINDS = kinds();
let stopPostgres: (() => Promise<void>) | null = null;
let dir: string;
const opened: Store[] = [];
const open = async (k: Kind, more: Options = {}) => { const s = await openStore(k.id, { ...k.options, ...more }, dir); opened.push(s); await s.init(); return s; };
const empty = async (k: Kind, more: Options = {}) => { const s = await open(k, more); await s.tx((t) => t.clear()); return s; };

beforeAll(async () => { stopPostgres = await startPostgres(); }, 60_000);
afterAll(async () => { await stopPostgres?.(); });
beforeEach(() => { dir = tempDir(); });
afterEach(async () => { for (const s of opened.splice(0)) await s.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); });

it('offers every adapter in the contract', () => { expect(STORES.map((s) => s.id)).toEqual(['sqlite', 'json', 'postgres', 'mysql', 'libsql']); });

describe.each(KINDS)('$name', (k) => {
  it('keeps every field, updates in place and deletes', async () => {
    const s = await empty(k);
    await s.ping();
    const p = part(), bare = part({ id: 'p2', model: null, catalog: null, imageKey: null, specs: [], notes: '', quantity: 3_000_000_000 }), pr = project();
    await s.tx(async (t) => { await t.putPart(p); await t.putPart(bare); await t.putProject(pr); });
    await s.tx(async (t) => {
      expect(await t.getPart(p.id)).toEqual(p);
      expect(await t.getPart('p2', { lock: true })).toEqual(bare);
      expect(await t.getPart('nope')).toBeNull();
      expect(await t.getProject(pr.id)).toEqual(pr);
      expect(await t.getProject('nope')).toBeNull();
      await t.putPart({ ...p, quantity: 7, notes: 'new' });
      await t.putPart({ ...p, quantity: 8, notes: 'newer' });
      await t.putProject({ ...pr, status: 'done' });
      expect(await t.getPart(p.id)).toEqual({ ...p, quantity: 8, notes: 'newer' });
    });
    await s.tx(async (t) => { await t.deletePart('p2'); await t.deleteProject(pr.id); });
    await s.tx(async (t) => { expect((await t.listParts()).map((x) => x.quantity)).toEqual([8]); expect(await t.listProjects()).toEqual([]); }, { readonly: true });
  });

  it('filters allocations: null is the bench, undefined is everything', async () => {
    const s = await empty(k);
    const a = part(), b = part(), pr = project();
    const all = [alloc(a.id, null), alloc(a.id, pr.id, 2), alloc(b.id, pr.id, 3)];
    await s.tx(async (t) => { await t.putPart(a); await t.putPart(b); await t.putProject(pr); for (const x of all) await t.putAllocation(x); });
    await s.tx(async (t) => {
      const ids = async (f?: Parameters<typeof t.listAllocations>[0]) => (await t.listAllocations(f)).map((x) => x.id).sort();
      const want = (...i: number[]) => i.map((n) => all[n]!.id).sort();
      expect(await ids()).toEqual(want(0, 1, 2));
      expect(await ids({ projectId: undefined })).toEqual(want(0, 1, 2));
      expect(await ids({ projectId: null })).toEqual(want(0));
      expect(await ids({ projectId: pr.id })).toEqual(want(1, 2));
      expect(await ids({ partId: a.id, projectId: pr.id })).toEqual(want(1));
      expect((await t.listAllocations({ projectId: null }))[0]).toEqual(all[0]);
      await t.putAllocation({ ...all[0]!, quantity: 9 });
      await t.deleteAllocation(all[1]!.id);
      expect((await t.listAllocations({ partId: a.id })).map((x) => x.quantity)).toEqual([9]);
    });
  });

  it('lists movements newest first, later writes first within a millisecond', async () => {
    const s = await empty(k);
    const same = Array.from({ length: 20 }, (_, n) => move('a', { note: String(n) }));
    const early = move('b', { at: '2025-01-01T00:00:00.000Z', projectId: 'x', projectName: 'X' });
    const late = move('a', { at: '2027-01-01T00:00:00.000Z' });
    await s.tx(async (t) => { await t.addMovement(late); for (const m of same) await t.addMovement(m); await t.addMovement(early); });
    await s.tx(async (t) => {
      expect(await t.listMovements()).toEqual([late, ...[...same].reverse(), early]);
      expect(await t.listMovements({ limit: 2 })).toEqual([late, same[19]]);
      expect(await t.listMovements({ projectId: 'x' })).toEqual([early]);
      expect((await t.listMovements({ partId: 'a', limit: 100 })).length).toBe(21);
      for (let n = 0; n < 60; n++) await t.addMovement(move('c'));
      expect((await t.listMovements()).length).toBe(50);
    });
  });

  it('undoes everything when the work fails', async () => {
    const s = await empty(k);
    const p = part();
    await s.tx(async (t) => { await t.putPart(p); await t.addMovement(move(p.id)); });
    const before = await dump(s);
    await expect(s.tx(async (t) => {
      await t.putPart({ ...p, quantity: 1 }); await t.putPart(part()); await t.putProject(project()); await t.putAllocation(alloc(p.id, null)); await t.addMovement(move(p.id));
      expect((await t.listParts()).length).toBe(2);
      throw new Error('stop');
    })).rejects.toThrow('stop');
    await expect(s.tx(async (t) => { await t.clear(); throw new Error('stop'); })).rejects.toThrow('stop');
    expect(await dump(s)).toEqual(before);
  });

  it('never hands out more than there is: 50 at once on 30 units', async () => {
    const s = await empty(k);
    const svc = new InventoryService(s);
    const p = await svc.createPart({ name: 'LED', quantity: 30 }, who);
    const r = await Promise.allSettled(Array.from({ length: 50 }, () => svc.usePart(p.id, {}, who)));
    expect(r.filter((x) => x.status === 'fulfilled').length).toBe(30);
    for (const x of r) if (x.status === 'rejected') expect(x.reason).toMatchObject({ code: 'not_enough' });
    const d = await svc.getPart(p.id);
    expect([d.available, d.inUse, d.usedIn.length]).toEqual([0, 30, 1]);
    expect((await svc.movements({ partId: p.id })).length).toBe(31);
  });

  it('is all still there after a restart', async () => {
    const s = await empty(k);
    const svc = new InventoryService(s);
    const p = await svc.createPart({ name: 'Servo', category: 'motor', quantity: 5, specs: [{ label: 'V', value: '6' }] }, who);
    const pr = await svc.createProject({ name: 'Arm' });
    await svc.usePart(p.id, { quantity: 2, projectId: pr.id }, who);
    const before = await dump(s);
    await s.close();
    const again = await open(k);
    await again.init();
    expect(await dump(again)).toEqual(before);
  });

  it('copies in, refuses a target in use, and overwrites when told to', async () => {
    const src = new MemoryStore();
    const parts = Array.from({ length: 450 }, (_, n) => part({ name: `p${n}` })), pr = project();
    await src.tx(async (t) => { await t.putProject(pr); for (const p of parts) { await t.putPart(p); await t.putAllocation(alloc(p.id, pr.id)); await t.addMovement(move(p.id)); } });
    const s = await empty(k);
    expect(await copyStore(src, s)).toEqual({ parts: 450, projects: 1 });
    expect(await dump(s)).toEqual(await dump(src));

    const other = new MemoryStore();
    await other.tx((t) => t.putPart(part({ id: 'only' })));
    await expect(copyStore(other, s)).rejects.toMatchObject({ code: 'conflict' });
    expect(await dump(s)).toEqual(await dump(src));
    expect(await copyStore(other, s, { overwrite: true })).toEqual({ parts: 1, projects: 0 });
    expect(await dump(s)).toEqual(await dump(other));
  });

  if (!k.shared) return;

  it('stays correct with two putbacks on one database', async () => {
    const [a, b] = [await empty(k), await open(k)];
    const [sa, sb] = [new InventoryService(a), new InventoryService(b)];
    const p = await sa.createPart({ name: 'LED', quantity: 30 }, who);
    const r = await Promise.allSettled(Array.from({ length: 50 }, (_, n) => (n % 2 ? sa : sb).usePart(p.id, {}, who)));
    expect(r.flatMap((x) => (x.status === 'rejected' && x.reason.code !== 'not_enough' ? [x.reason] : []))).toEqual([]);
    expect(r.filter((x) => x.status === 'fulfilled').length).toBe(30);
    const names = await Promise.allSettled(Array.from({ length: 6 }, (_, n) => (n % 2 ? sa : sb).createProject({ name: 'Same' })));
    expect(names.filter((x) => x.status === 'fulfilled').length).toBe(1);
  });

  it('reads one consistent moment while someone else writes', async () => {
    const [a, b] = [await empty(k), await open(k)];
    await a.tx((t) => t.putPart(part({ id: 'one' })));
    await a.tx(async (t) => {
      expect((await t.listParts()).length).toBe(1);
      await b.tx((u) => u.putPart(part({ id: 'two' })));
      expect((await t.listParts()).length).toBe(1);
    }, { readonly: true });
    expect((await a.tx((t) => t.listParts())).length).toBe(2);
  });

  it('keeps the shop map, updates it in place and deletes', async () => {
    const s = await empty(k);
    const u = { id: 'm1', name: 'Rack', imageKey: null, aspect: 1.5, spots: [{ id: 's', shelf: '2', bucket: '', x: 0.1, y: 0.2, w: 0.5, h: 0.1 }], createdAt: T, updatedAt: T };
    await s.tx((t) => t.putMapUnit(u));
    await s.tx((t) => t.putMapUnit({ ...u, name: 'Bench' }));
    await s.close();
    const again = await open(k);
    expect(await again.tx((t) => t.listMapUnits())).toEqual([{ ...u, name: 'Bench' }]);
    await again.tx((t) => t.deleteMapUnit('m1'));
    expect(await again.tx((t) => t.listMapUnits())).toEqual([]);
  });

  it('upgrades a database made before parts could be reserved, keeping what is in it', async () => {
    const s = await empty(k);
    const p = part();
    await s.tx((t) => t.putPart(p));
    if (k.id !== 'json') {
      await (s as unknown as { driver: { tx: (m: string, f: (q: (s: string) => Promise<unknown>) => Promise<void>) => Promise<void> } }).driver.tx('write', async (q) => { await q('DROP TABLE pb_reservations'); await q('DROP TABLE pb_map_units'); await q('UPDATE pb_meta SET version = 1'); });
    }
    await s.close();
    const again = await open(k);
    const r = { id: randomUUID(), partId: p.id, projectId: 'pr', quantity: 2, actor: 'Claude', updatedAt: T };
    await again.tx((t) => t.putReservation(r));
    expect(await again.tx((t) => t.listReservations({ partId: p.id }))).toEqual([r]);
    expect((await again.tx((t) => t.listParts())).map((x) => x.id)).toEqual([p.id]);
  });

  it('can be set up by two copies starting together, and refuses a newer format', async () => {
    const raw = async (sql: string[]) => { const s = await openStore(k.id, k.options, dir); await (s as unknown as { driver: { tx: (m: string, f: (q: (s: string) => Promise<unknown>) => Promise<void>) => Promise<void> } }).driver.tx('write', async (q) => { for (const x of sql) await q(x); }); await s.close(); };
    await raw(['pb_parts', 'pb_projects', 'pb_allocations', 'pb_reservations', 'pb_movements', 'pb_map_units', 'pb_meta'].map((t) => `DROP TABLE IF EXISTS ${t}`));
    const both = [await openStore(k.id, k.options, dir), await openStore(k.id, k.options, dir)];
    opened.push(...both);
    await Promise.all(both.map((s) => s.init()));
    await both[0]!.tx((t) => t.putPart(part()));
    expect((await both[1]!.tx((t) => t.listParts())).length).toBe(1);
    await raw(['UPDATE pb_meta SET version = 99']);
    await expect(open(k)).rejects.toThrow(/newer putback/);
    await raw(['UPDATE pb_meta SET version = 2']);
  });
});

describe('moving between kinds', () => {
  it.each(KINDS.flatMap((a) => KINDS.filter((b) => b !== a).map((b) => [a.name, b.name, a, b] as const)))('%s to %s and back', async (_a, _b, from, to) => {
    const [a, b] = [await empty(from), await empty(to)];
    const svc = new InventoryService(a);
    const p = await svc.createPart({ name: 'Relay', quantity: 9, shelf: '1', specs: [{ label: 'V', value: '5' }] }, who);
    const pr = await svc.createProject({ name: 'Greenhouse' });
    await svc.usePart(p.id, { quantity: 4, projectId: pr.id }, who);
    await svc.usePart(p.id, {}, who);
    const start = await dump(a);
    await copyStore(a, b);
    expect(await dump(b)).toEqual(start);
    await copyStore(b, a, { overwrite: true });
    expect(await dump(a)).toEqual(start);
  });
});

const pg = KINDS.find((k) => k.id === 'postgres');
describe.skipIf(!pg)('postgres only', () => {
  it('survives the server dropping its connections', async () => {
    const s = await empty(pg!);
    await Promise.all([1, 2, 3].map(() => s.tx((t) => t.listParts())));
    const { default: driver } = await import('pg');
    const c = new driver.Client({ connectionString: pg!.options.url as string });
    await c.connect();
    await c.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = current_user AND pid <> pg_backend_pid()');
    await s.tx((t) => t.putPart(part()));
    expect((await s.tx((t) => t.listParts())).length).toBe(1);
    await c.end();
  });
  it('runs the work again after a deadlock', async () => {
    const s = await empty(pg!);
    let n = 0;
    await s.tx(async (t) => { await t.putPart(part()); if (n++ < 2) throw Object.assign(new Error('deadlock detected'), { code: '40P01' }); });
    expect(n).toBe(3);
    expect((await s.tx((t) => t.listParts())).length).toBe(1);
  });
  it('does not report success when Postgres threw the work away', async () => {
    const s = await empty(pg!);
    await expect(s.tx(async (t) => { await t.putPart({ ...part(), quantity: 'x' as unknown as number }); await t.listParts().catch(() => {}); })).rejects.toThrow(/could not be saved/);
  });
  it('explains a wrong password and a missing database', async () => {
    const u = new URL(pg!.options.url as string);
    const say = async (o: Options) => { const s = await openStore('postgres', { url: undefined, host: u.hostname, port: u.port, user: 'putback', password: decodeURIComponent(u.password), database: 'putback', ...o }, dir); opened.push(s); return s.ping(); };
    await say({});
    await expect(say({ password: 'wrong' })).rejects.toThrow(/did not accept the password for user "putback"/);
    await expect(say({ database: 'nope' })).rejects.toThrow(/no database called "nope"/);
    await expect(say({ ssl: 'require' })).rejects.toThrow(/does not speak SSL/);
  });
});

describe('errors a person can act on', () => {
  const ping = async (id: string, o: Options) => { const s = await openStore(id, o, dir); opened.push(s); await s.ping(); };
  it.each([
    ['postgres', { host: '127.0.0.1', port: '1' }, /Could not reach 127\.0\.0\.1:1: connection refused\. Is Postgres running and listening/],
    ['mysql', { host: '127.0.0.1', port: '1' }, /Could not reach 127\.0\.0\.1:1: connection refused\. Is MySQL/],
    ['libsql', { url: 'http://127.0.0.1:8501' }, /Could not reach http:\/\/127\.0\.0\.1:8501: connection refused/],
    ['libsql', { url: 'ws://127.0.0.1:1' }, /Could not reach ws:\/\/127\.0\.0\.1:1/],
    ['postgres', { host: 'no-such-host.invalid' }, /Could not find a machine called "no-such-host\.invalid"/],
    ['postgres', { url: 'postgres://u:p#1@h/db' }, /put it in the Password field/],
    ['mysql', { url: 'postgres://u:p@h/db' }, /not a MySQL connection address/],
    ['postgres', {}, /Say where Postgres is/],
    ['libsql', { url: ':memory:' }, /forget everything/],
  ])('%s %j', async (id, o, message) => { const e = await ping(id, o as Options).catch((x) => x); expect(e.message).toMatch(message); expect(e.name === 'Error' && e.code).toMatch(/invalid|unavailable/); });

  it('sqlite and json say when the path is wrong', async () => {
    writeFileSync(join(dir, 'text.db'), 'this is not a database, it is a long enough piece of text to be sure about that');
    await expect(ping('sqlite', { path: 'text.db' })).rejects.toThrow(/is not a SQLite database/);
    await expect(ping('sqlite', { path: 'text.db/x.db' })).rejects.toThrow(/is a file, not a folder/);
    await expect(ping('json', { path: 'text.db' })).rejects.toThrow(/not readable/);
    mkdirSync(join(dir, 'folder'));
    await expect(ping('json', { path: 'folder' })).rejects.toThrow(/is a folder/);
  });
  it('puts a relative or file: path in the data folder', async () => {
    await ping('sqlite', { path: 'file:sub/a.db' });
    expect(existsSync(join(dir, 'sub/a.db'))).toBe(true);
  });
});

describe('json file', () => {
  const json = KINDS.find((k) => k.id === 'json')!;
  const file = () => join(dir, 'putback.json');

  it('is readable, and doubles as a backup', async () => {
    const s = await open(json);
    await s.tx(async (t) => { await t.putPart(part({ name: 'Readable' })); await t.addMovement(move('a', { note: 'first' })); await t.addMovement(move('a', { note: 'second' })); });
    const text = readFileSync(file(), 'utf8');
    expect(text).toContain('\n      "name": "Readable",\n');
    expect(JSON.parse(text).movements.map((m: Movement) => m.note)).toEqual(['first', 'second']);
    const svc = new InventoryService(new MemoryStore());
    await svc.restore(JSON.parse(text));
    expect((await svc.listParts()).length).toBe(1);
  });
  it('picks up outside edits instead of overwriting them', async () => {
    const s = await open(json);
    await s.tx((t) => t.putPart(part({ id: 'a', name: 'Old' })));
    writeFileSync(file(), readFileSync(file(), 'utf8').replace('"Old"', '"Synced"'));
    await s.tx((t) => t.putPart(part({ id: 'b' })));
    expect(JSON.parse(readFileSync(file(), 'utf8')).parts.map((p: Part) => p.name)).toEqual(['Synced', '10k resistor']);
  });
  it('leaves a conflicted file alone', async () => {
    const s = await open(json);
    const text = '<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> other\n';
    writeFileSync(file(), text);
    await expect(s.tx((t) => t.putPart(part()))).rejects.toThrow(/merge conflict/);
    expect(readFileSync(file(), 'utf8')).toBe(text);
  });
  it('keeps the old state when saving fails', async () => {
    const s = await open(json);
    await s.tx((t) => t.putPart(part({ id: 'a' })));
    mkdirSync(join(dir, `.putback.json.${process.pid}.tmp`)); // the temp file cannot be written
    await expect(s.tx((t) => t.putPart(part({ id: 'b' })))).rejects.toThrow();
    expect((await s.tx((t) => t.listParts(), { readonly: true })).map((p) => p.id)).toEqual(['a']);
  });

  const lock = () => join(dir, 'putback.json.lock');
  const holder = async () => {
    const child = fork(join(import.meta.dirname, 'hold-json.ts'), [dir], { execArgv: ['--import', 'tsx'], stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    await new Promise((r, x) => { child.once('message', r); child.once('exit', (c) => x(new Error(`helper stopped with ${c}`))); });
    return child;
  };
  it('refuses a second process, and recovers when the first one is killed', async () => {
    const child = await holder();
    await expect(open(json)).rejects.toThrow(/Another putback is already using/);
    const dead = new Promise((r) => child.once('exit', r));
    child.kill('SIGKILL');
    await dead;
    expect(existsSync(lock())).toBe(true);
    const s = await open(json);
    expect((await s.tx((t) => t.listParts())).map((p) => p.name)).toEqual(['From the other process']);
    await s.close();
    expect(existsSync(lock())).toBe(false);
  }, 30_000);
  it('refuses a second copy in the same process, and allows it after close', async () => {
    const s = await open(json);
    await expect(open(json)).rejects.toMatchObject({ code: 'conflict' });
    await s.close();
    await open(json);
  });
  it('recovers after a container restart that reuses the process id', async () => {
    writeFileSync(lock(), JSON.stringify({ token: 'x', pid: process.pid, host: hostname() }));
    await open(json);
  });
  it('waits out the lock of a container that is gone', async () => {
    writeFileSync(lock(), JSON.stringify({ token: 'x', pid: 1, host: 'another-machine' }));
    const s = new JsonStore(file(), 1500);
    opened.push(s);
    const start = Date.now();
    await s.init();
    expect(Date.now() - start).toBeGreaterThan(1400);
  });
  it('stops saving once another machine has taken over', async () => {
    const s = await open(json);
    await s.tx((t) => t.putPart(part({ id: 'a' })));
    writeFileSync(lock(), JSON.stringify({ token: 'x', pid: 1, host: 'another-machine' }));
    await expect(s.tx((t) => t.putPart(part({ id: 'b' })))).rejects.toThrow(/has taken over/);
    expect(JSON.parse(readFileSync(file(), 'utf8')).parts.length).toBe(1);
  });
});
