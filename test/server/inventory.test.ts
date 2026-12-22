import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { PNG, boot } from './helpers.js';

describe('parts', () => {
  it('creates, reads, filters, changes and deletes', async () => {
    const { call, part } = await boot();
    const p = await part();
    expect(p).toMatchObject({ available: 50, inUse: 0, status: 'ok', shelf: '2', bucket: '14' });
    await part({ name: 'Servo', category: 'motor', quantity: 0, shelf: '3' });
    expect((await call('GET', '/parts?shelf=2&q=10K+res&category=resistor&status=available&sort=location')).json.parts).toHaveLength(1);
    expect((await call('GET', '/parts?category=&q=')).json.parts).toHaveLength(2);
    expect((await call('GET', '/parts?category=nonsense')).status).toBe(400);
    expect((await call('GET', '/parts?sort=nonsense')).status).toBe(400);

    const moved = await call('PATCH', `/parts/${p.id}`, { shelf: '4', notes: 'x' });
    expect(moved.json).toMatchObject({ shelf: '4', notes: 'x' });
    const stock = await call('PATCH', `/parts/${p.id}`, { quantity: 3 });
    expect(stock.status).toBe(400); expect(stock.json.error.message).toContain('history adds up');
    expect((await call('GET', `/parts/${p.id}`)).json.recent[0].kind).toBe('moved');
    expect((await call('PATCH', '/parts/nope', { name: 'x' })).status).toBe(404);

    expect((await call('DELETE', `/parts/${p.id}`)).status).toBe(204);
    expect((await call('GET', `/parts/${p.id}`)).json.error).toMatchObject({ code: 'not_found' });
    expect((await call('DELETE', `/parts/${p.id}`)).status).toBe(404);
  });

  it('rejects bad input in plain words', async () => {
    const { call } = await boot();
    expect((await call('POST', '/parts', {})).json.error.code).toBe('invalid');
    expect((await call('POST', '/parts', { name: '  ' })).json.error.message).toBe('Give the part a name.');
    expect((await call('POST', '/parts', { name: 'x', quantity: -1 })).status).toBe(400);
    expect((await call('POST', '/parts', { name: 'x', quantity: 1.5 })).status).toBe(400);
    expect((await call('POST', '/parts', { name: 'x', datasheetUrl: 'javascript:alert(1)' })).status).toBe(400);
    expect((await call('POST', '/parts', '{"name":')).json.error.message).toBe('That is not valid JSON.');
    expect((await call('POST', '/parts', { name: 'x', notes: 'y'.repeat(2 * 1024 * 1024) })).json.error.message).toContain('too big');
  });
});

describe('stock', () => {
  it('use, return, restock, consume and count, for a project and the bench', async () => {
    const { call, part } = await boot();
    const p = await part(), at = `/parts/${p.id}`;
    const w = (await call('POST', '/projects', { name: 'Weather station' })).json;

    const used = await call('POST', `${at}/use`, { quantity: 2, projectId: w.id, note: 'pull-ups' }, { 'X-putback-Actor': 'Claude' });
    expect(used.status).toBe(200);
    expect(used.json.movement).toMatchObject({ kind: 'used', quantity: 2, projectName: 'Weather station', actor: 'Claude', note: 'pull-ups' });
    expect(used.json.part).toMatchObject({ available: 48, inUse: 2, quantity: 50 });
    expect((await call('POST', `${at}/use`, { quantity: 3, projectId: null })).json.movement).toMatchObject({ projectId: null, actor: 'You' });

    // two places: must say which
    const which = await call('POST', `${at}/return`, { quantity: 1 });
    expect(which.status).toBe(409); expect(which.json.error).toMatchObject({ code: 'conflict' }); expect(which.json.error.details.outIn).toHaveLength(2);
    expect((await call('POST', `${at}/return`, { quantity: 1, projectId: w.id })).json.part.available).toBe(46);
    expect((await call('POST', `${at}/return`, { quantity: 9, projectId: w.id })).json.error.code).toBe('not_enough');
    expect((await call('POST', `${at}/consume`, { quantity: 1, projectId: null })).json.part).toMatchObject({ quantity: 49, inUse: 3 });
    expect((await call('POST', `${at}/consume`, { quantity: 6 })).json.part).toMatchObject({ quantity: 43, available: 40 });
    expect((await call('POST', `${at}/restock`, { quantity: 10 })).json.part.available).toBe(50);
    expect((await call('POST', `${at}/count`, { inDrawer: 8 })).json.part).toMatchObject({ available: 8, quantity: 11, status: 'low' });

    const much = await call('POST', `${at}/use`, { quantity: 99, projectId: null });
    expect(much.status).toBe(409); expect(much.json.error).toMatchObject({ code: 'not_enough', details: { available: 8, requested: 99 } });
    for (const verb of ['use', 'restock', 'consume', 'return']) {
      expect((await call('POST', `${at}/${verb}`, { quantity: 0, projectId: null })).status, verb).toBe(400);
      expect((await call('POST', `${at}/${verb}`, { quantity: 'two' })).status, verb).toBe(400);
      expect((await call('POST', `/parts/nope/${verb}`, { quantity: 1 })).status, verb).toBe(404);
    }
    expect((await call('POST', `${at}/use`, { quantity: 1, projectId: 'nope' })).status).toBe(404);
    expect((await call('POST', `${at}/count`, { inDrawer: -1 })).status).toBe(400);
    expect((await call('POST', `${at}/count`, {})).status).toBe(400);
    expect((await call('DELETE', at)).json.error.message).toContain('still out');

    expect((await call('GET', `/movements?partId=${p.id}&limit=3`)).json.movements).toHaveLength(3);
    expect((await call('GET', '/movements?limit=0')).status).toBe(400);
    expect((await call('GET', '/summary')).json).toMatchObject({ partTypes: 1, units: 11, available: 8, inProjects: 1, onBench: 2, low: 1 });
    expect((await call('GET', '/facets')).json.shelves).toEqual([{ value: '2', count: 1 }]);
  });
});

describe('projects', () => {
  it('lists, changes and deletes, putting parts back when asked', async () => {
    const { call, part } = await boot();
    const p = await part(), w = await call('POST', '/projects', { name: 'Robot arm' });
    expect(w.status).toBe(201);
    expect((await call('POST', '/projects', { name: 'robot ARM' })).json.error.code).toBe('conflict');
    expect((await call('POST', '/projects', { name: 'x', status: 'maybe' })).status).toBe(400);
    await call('POST', `/parts/${p.id}/use`, { quantity: 5, projectId: w.json.id });
    expect((await call('GET', '/projects')).json.projects[0]).toMatchObject({ partCount: 1, unitCount: 5 });
    expect((await call('GET', `/projects/${w.json.id}`)).json.parts[0].quantity).toBe(5);
    expect((await call('PATCH', `/projects/${w.json.id}`, { status: 'done' })).json.status).toBe('done');
    expect((await call('DELETE', `/projects/${w.json.id}`)).status).toBe(409);
    expect((await call('DELETE', `/projects/${w.json.id}?returnParts=true`)).status).toBe(204);
    expect((await call('GET', `/parts/${p.id}`)).json.available).toBe(50);
    expect((await call('GET', `/projects/${w.json.id}`)).status).toBe(404);
  });
});

describe('backup, import and sample', () => {
  it('loads believable sample data into an empty inventory only', async () => {
    const { call } = await boot();
    expect((await call('POST', '/sample', {})).status).toBe(201);
    expect((await call('POST', '/sample', {})).json.error.code).toBe('conflict');
    const s = (await call('GET', '/export.json')).json, sum = (await call('GET', '/summary')).json;
    expect(s.parts.length).toBeGreaterThanOrEqual(44); expect(s.projects).toHaveLength(4);
    expect(new Set(s.parts.map((p: any) => p.shelf)).size).toBe(4);
    expect(new Set(s.parts.map((p: any) => `${p.shelf}/${p.bucket}`)).size).toBe(s.parts.length);
    expect(s.parts.every((p: any) => p.catalog === null)).toBe(true);
    expect(sum.low).toBeGreaterThanOrEqual(3); expect(sum.out).toBeGreaterThanOrEqual(2); expect(sum.onBench).toBeGreaterThanOrEqual(3);
    expect(new Set(s.movements.map((m: any) => m.actor))).toEqual(new Set(['You', 'Claude']));
    // stock must equal what the history says
    for (const p of s.parts) {
      let n = 0;
      for (const m of s.movements.filter((m: any) => m.partId === p.id).sort((a: any, b: any) => a.at.localeCompare(b.at))) n = m.kind === 'added' ? n + m.quantity : m.kind === 'consumed' ? n - m.quantity : m.kind === 'counted' ? m.quantity : n;
      const out = s.allocations.filter((a: any) => a.partId === p.id).reduce((x: number, a: any) => x + a.quantity, 0);
      expect(n, p.name).toBe(p.quantity); expect(p.quantity, p.name).toBeGreaterThanOrEqual(out);
    }
    expect((await call('POST', '/restore', s)).status).toBe(200); // passes our own integrity check
  });

  it('restores a backup and refuses a damaged one without touching anything', async () => {
    const a = await boot(), b = await boot();
    const p = await a.part(), w = (await a.call('POST', '/projects', { name: 'P' })).json;
    await a.call('POST', `/parts/${p.id}/use`, { quantity: 4, projectId: w.id });
    const exp = await a.call('GET', '/export.json');
    expect(exp.headers.get('content-disposition')).toMatch(/attachment; filename="putback-\d{4}-\d\d-\d\d\.json"/);
    await b.part({ name: 'Keep me' });
    const damaged = structuredClone(exp.json); damaged.allocations[0].quantity = 5000;
    expect((await b.call('POST', '/restore', damaged)).json.error.message).toContain('more 10k resistor is out than you own');
    const evil = structuredClone(exp.json); evil.parts[0].imageKey = '../config.json';
    expect((await b.call('POST', '/restore', evil)).status).toBe(400);
    expect((await b.call('POST', '/restore', { hello: 1 })).status).toBe(400);
    expect((await b.call('GET', '/parts')).json.parts[0].name).toBe('Keep me');
    expect((await b.call('POST', '/restore', exp.json)).json).toEqual({ parts: 1, projects: 1 });
    expect((await b.call('GET', `/parts/${p.id}`)).json).toMatchObject({ available: 46, inUse: 4 });
  });

  it('exports and imports CSV, reporting rows it could not add', async () => {
    const { call, part } = await boot();
    await part();
    const csv = await call('GET', '/export.csv');
    expect(csv.headers.get('content-type')).toContain('text/csv'); expect(csv.text).toContain('10k resistor');
    const { rows } = (await call('POST', '/import/preview', { adapter: 'csv', text: csv.text })).json;
    expect(rows[0]).toMatchObject({ name: '10k resistor', quantity: 50, shelf: '2', bucket: '14' });
    const r = await call('POST', '/import', { rows: [...rows, { name: 'Bad link', quantity: 1, datasheetUrl: 'ftp://x' }] });
    expect(r.json).toMatchObject({ created: 0, restocked: 1, skipped: [{ name: 'Bad link' }] });
    expect((await call('POST', '/import', { rows: [] })).status).toBe(400);
    expect((await call('POST', '/import/preview', { adapter: 'nope' })).status).toBe(400);
  });

  it('fetches pictures of imported parts, and only pictures', async () => {
    const web = createServer((q, r) => { if (q.url === '/moved') r.writeHead(302, { location: '/a.png' }).end(); else if (q.url === '/a.png') r.end(PNG); else r.end('<html>'); }).listen(0, '127.0.0.1');
    await new Promise((r) => web.once('listening', r));
    const at = `http://127.0.0.1:${(web.address() as AddressInfo).port}`, { call } = await boot();
    expect((await call('POST', '/import', { rows: [{ name: 'With', quantity: 1, imageUrl: `${at}/moved` }, { name: 'Without', quantity: 1, imageUrl: `${at}/page` }] })).json.created).toBe(2);
    let parts: any[] = [];
    for (let i = 0; i < 100 && !parts[0]?.imageKey; i++) { await new Promise((r) => setTimeout(r, 20)); parts = (await call('GET', '/parts?sort=name')).json.parts; }
    expect(parts.map((p) => !!p.imageKey)).toEqual([true, false]);
    web.close();
  });
});

describe('shipments', () => {
  it('adds to the drawer that has the part, makes the rest new, and can take it all back', async () => {
    const { call, part } = await boot();
    const have = await part({ name: 'NE555 timer', partNumber: 'NE555DR', quantity: 5 });
    const r = await call('POST', '/shipments', { lines: [{ name: 'NE555DR', partNumber: 'ne555dr', quantity: 10 }, { name: 'Widget', quantity: 2, shelf: '4' }, { name: 'widget', quantity: 3 }] });
    expect(r.status).toBe(201);
    expect(r.json.received).toMatchObject([{ partId: have.id, quantity: 10, created: false }, { name: 'Widget', quantity: 5, created: true }]);
    expect((await call('GET', `/parts/${have.id}`)).json.quantity).toBe(15);
    expect((await call('GET', '/parts')).json.parts).toHaveLength(2);
    const u = await call('POST', '/shipments/undo', { received: r.json.received });
    expect(u.json).toEqual({ undone: 2, kept: [] });
    expect((await call('GET', '/parts')).json.parts).toMatchObject([{ id: have.id, quantity: 5 }]);
    // a second undo finds nothing left to take back
    expect((await call('POST', '/shipments/undo', { received: r.json.received })).json.undone).toBe(0);
    expect((await call('GET', `/parts/${have.id}`)).json.quantity).toBe(5);
  });

  it('leaves a part alone when its stock has changed since the shipment', async () => {
    const { call, part } = await boot();
    const have = await part({ quantity: 5 });
    const r = await call('POST', '/shipments', { lines: [{ name: have.name, quantity: 10 }] });
    await call('POST', `/parts/${have.id}/use`, { quantity: 1 });
    expect((await call('POST', '/shipments/undo', { received: r.json.received })).json).toMatchObject({ undone: 0, kept: [{ name: have.name }] });
    expect((await call('GET', `/parts/${have.id}`)).json.quantity).toBe(15);
  });

  it('keeps a second drawer apart when the line names it, and lets an import skip or separate', async () => {
    const { call, part } = await boot();
    await part({ name: 'M3 screw', quantity: 100, shelf: '1', bucket: '1' });
    const rows = [{ name: 'M3 screw', quantity: 50 }];
    expect((await call('POST', '/import', { rows, existing: 'skip' })).json).toMatchObject({ created: 0, restocked: 0, skipped: [{ name: 'M3 screw' }] });
    expect((await call('POST', '/import', { rows, existing: 'separate' })).json).toMatchObject({ created: 1, restocked: 0 });
    expect((await call('POST', '/import', { rows: [{ name: 'M3 screw', quantity: 1, shelf: '7' }] })).json).toMatchObject({ created: 1 });
    expect((await call('GET', '/parts')).json.parts.map((p: any) => p.quantity).sort((a: number, b: number) => a - b)).toEqual([1, 50, 100]);
  });
});

describe('full backup', () => {
  it('brings photos with it to another putback', async () => {
    const a = await boot(), b = await boot();
    const p = await a.part();
    expect((await a.raw('PUT', `/api/v1/parts/${p.id}/image`, new Uint8Array(PNG), { 'content-type': 'image/png' })).status).toBe(200);
    const zip = new Uint8Array(await (await a.raw('GET', '/api/v1/export.zip')).arrayBuffer());
    const put = (body: Uint8Array) => b.raw('POST', '/api/v1/restore', body as Uint8Array<ArrayBuffer>, { 'content-type': 'application/zip' });
    expect(await (await put(zip)).json()).toEqual({ parts: 1, projects: 0, files: 1, missing: 0 });
    const key = (await b.call('GET', `/parts/${p.id}`)).json.imageKey;
    expect(new Uint8Array(await (await b.raw('GET', `/api/v1/files/${key}`)).arrayBuffer())).toEqual(new Uint8Array(PNG));
    expect((await put(new Uint8Array([1, 2, 3]))).status).toBe(400);
    expect((await put(zip.slice(0, 40))).status).toBe(400);
    expect((await b.call('GET', '/parts')).json.parts).toHaveLength(1);
  });
});
