/** The real inventory rules over memory storage, with canned setup and lookup answers. For building and testing the web app only. */
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { serve } from '@hono/node-server';
import { Hono, type Context } from 'hono';
import { FEATURES, PRESETS, type CostReport, type Features } from '../../src/core/features';
import { InventoryService } from '../../src/core/service';
import { AppError, type AppEvent } from '../../src/core/types';
import { MemoryStore } from '../../src/storage/memory';
import { seed } from './seed';

export interface MockOptions { /** 0 picks a free one */ port: number; parts?: number; long?: boolean; setupDone?: boolean; token?: string; features?: Partial<Features>; costs?: boolean; webDir?: string; /** Answer like putback cloud, to a signed-in person */ hosted?: { signedIn?: boolean; plan?: 'active' | 'none'; agents?: boolean } }
const TYPES: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
const STATUS = { not_found: 404, invalid: 400, conflict: 409, not_enough: 409, unavailable: 503, feature_off: 403, unauthorized: 401 } as const;

/** Made-up numbers so the layout can be judged. The real ones come from scripts/measure-costs.ts. */
const COSTS: CostReport = {
  measuredOn: 'mock data, not a measurement', baseMemoryMb: 70,
  features: {
    mcp: { level: 'low', serverMemoryMb: 6, summary: 'Memory while an agent is connected.' }, live: { level: 'low', serverMemoryMb: 1, summary: 'One open connection for each screen.' },
    photos: { level: 'low', serverMemoryMb: 2, summary: 'Loads a photo only when it is shown.', diskNote: 'About 200 KB for each photo.' }, lookup: { level: 'low', serverMemoryMb: 4, summary: 'Runs when you look something up.', networkNote: 'Asks the catalogs you turn on.' },
    library: { level: 'medium', serverMemoryMb: 18, summary: 'A search index that stays open.', diskNote: '60 MB on disk.' }, models3d: { level: 'medium', serverMemoryMb: 9, summary: 'Fetches and stores one model at a time.', diskNote: '1 to 5 MB for each model.', browserNote: 'Loads 700 KB and uses the graphics chip while a model is open.' },
    connections: { level: 'low', serverMemoryMb: 7, summary: 'One open connection for each app.' }, metrics: { level: 'none', serverMemoryMb: 0, summary: 'Runs only when Grafana asks.' }, motion: { level: 'none', serverMemoryMb: 0, summary: 'Nothing on the server.', browserNote: 'A short animation when stock changes.' },
  },
};
const text = (key: string, label: string, x = {}) => ({ key, label, type: 'text' as const, ...x });
const secret = (key: string, label: string, x = {}) => ({ key, label, type: 'secret' as const, ...x });
const ADAPTERS = {
  stores: [
    { id: 'sqlite', label: 'SQLite', description: 'One file in the data folder. Nothing to set up.', runs: 'local', options: [] },
    { id: 'json', label: 'JSON file', description: 'Readable text, good for small walls.', runs: 'local', options: [] },
    { id: 'postgres', label: 'PostgreSQL', description: 'Use a database you already run.', runs: 'self-hosted', options: [text('host', 'Host', { required: true, placeholder: 'db.lan' }), { key: 'port', label: 'Port', type: 'number', default: 5432 }, text('database', 'Database', { required: true }), text('user', 'User', { required: true }), secret('password', 'Password', { required: true }), { key: 'ssl', label: 'Use TLS', type: 'boolean', default: false }] },
    { id: 'mysql', label: 'MySQL or MariaDB', description: 'Use a database you already run.', runs: 'self-hosted', options: [text('host', 'Host', { required: true })] },
    { id: 'libsql', label: 'Turso', description: 'Hosted SQLite.', runs: 'cloud', options: [text('url', 'Address', { required: true }), secret('authToken', 'Token', { required: true })] },
  ],
  files: [
    { id: 'disk', label: 'Data folder', description: 'Next to the database.', runs: 'local', options: [] },
    { id: 's3', label: 'S3 bucket', description: 'MinIO, Garage, R2, B2 or AWS.', runs: 'cloud', options: [text('endpoint', 'Endpoint'), text('bucket', 'Bucket', { required: true }), text('accessKeyId', 'Access key', { required: true }), secret('secretAccessKey', 'Secret key', { required: true })] },
    { id: 'webdav', label: 'WebDAV', description: 'Nextcloud and others.', runs: 'self-hosted', options: [text('url', 'Address', { required: true })] },
  ],
  catalogs: [
    { id: 'lcsc', label: 'LCSC', description: 'C-numbers from LCSC and JLCPCB. No account needed.', runs: 'cloud', options: [] },
    { id: 'mouser', label: 'Mouser', description: 'Needs a free API key.', runs: 'cloud', options: [secret('apiKey', 'API key', { required: true })] },
    { id: 'digikey', label: 'DigiKey', description: 'Needs a free client id and secret.', runs: 'cloud', options: [text('clientId', 'Client ID', { required: true }), secret('clientSecret', 'Client secret', { required: true })] },
  ],
  connections: [
    { id: 'mqtt', label: 'MQTT', description: 'Home Assistant finds your parts by itself.', runs: 'self-hosted', options: [text('url', 'Broker address', { required: true, placeholder: 'mqtt://homeassistant.lan' }), text('username', 'User'), secret('password', 'Password'), { key: 'discovery', label: 'Announce to Home Assistant', type: 'boolean', default: true }] },
    { id: 'webhook', label: 'Webhook', description: 'n8n, Node-RED and anything else with an address.', runs: 'self-hosted', options: [{ key: 'url', label: 'Address', type: 'url', required: true }] },
    { id: 'ntfy', label: 'ntfy', description: 'A phone notification when something runs low.', runs: 'self-hosted', options: [{ key: 'url', label: 'Topic address', type: 'url', required: true }] },
    { id: 'gotify', label: 'Gotify', description: 'A phone notification when something runs low.', runs: 'self-hosted', options: [{ key: 'url', label: 'Address', type: 'url', required: true }] },
    { id: 'discord', label: 'Discord', description: 'Posts in a channel when something runs low.', runs: 'cloud', options: [{ key: 'url', label: 'Webhook address', type: 'url', required: true }] },
  ],
  importers: [
    { id: 'csv', label: 'CSV file', description: 'From any spreadsheet.', runs: 'local', options: [] },
    { id: 'homebox', label: 'HomeBox', description: 'Reads your HomeBox items.', runs: 'self-hosted', options: [{ key: 'url', label: 'Address', type: 'url', required: true }, secret('token', 'Token', { required: true })] },
    { id: 'inventree', label: 'InvenTree', description: 'Reads your InvenTree stock.', runs: 'self-hosted', options: [{ key: 'url', label: 'Address', type: 'url', required: true }, secret('token', 'Token', { required: true })] },
  ],
};
const RESISTOR = { provider: 'lcsc', id: 'C25804', url: 'https://example.com/C25804', name: '10k 0603 resistor', partNumber: '0603WAF1002T5E', manufacturer: 'UNI-ROYAL', description: 'Thick film resistor 10 kΩ 1% 0.1 W', category: 'resistor', package: '0603', specs: [{ label: 'Resistance', value: '10 kΩ' }, { label: 'Tolerance', value: '1%' }], datasheetUrl: '', lcscId: 'C25804' };

export async function startMock(o: MockOptions) {
  const service = new InventoryService(new MemoryStore());
  if (o.parts) await seed(service, o.parts, o.long);
  const blobs = new Map<string, { data: Uint8Array; type: string }>();
  let token = o.token ?? '', session = false, blobN = 0;
  const config = {
    setupDone: o.setupDone ?? true, name: 'putback', features: { ...PRESETS.balanced.features, models3d: true, ...o.features }, storage: { adapter: 'sqlite', options: {} }, files: { adapter: 'disk', options: {} },
    catalogs: { lcsc: { enabled: true, options: {} } } as Record<string, unknown>, connections: [{ id: 'c1', adapter: 'mqtt', label: 'Home Assistant', enabled: true, options: { url: 'mqtt://ha.lan', password: '__set__' } }] as { id: string; enabled: boolean }[],
  };
  let signedIn = o.hosted?.signedIn ?? true;
  let connections = o.hosted?.agents ? [{ id: 't1', name: 'Claude', app: true, createdAt: Date.now() - 86_400_000, lastUsedAt: Date.now() - 120_000 }, { id: 't2', name: 'Workshop wall', app: false, createdAt: Date.now() - 86_400_000, lastUsedAt: Date.now() - 3_600_000 }] : [];
  const app = new Hono();
  app.onError((e, c) => (e instanceof AppError ? c.json({ error: { code: e.code, message: e.message, details: e.details } }, STATUS[e.code]) : (console.error(e), c.json({ error: { code: 'unavailable', message: 'The mock server failed.' } }, 500))));
  const A = '/api/v1', who = (c: Context) => ({ actor: c.req.header('X-putback-Actor') ?? 'You' });
  const id = (c: Context) => c.req.param('id')!;
  app.use(`${A}/*`, async (c, next) => { if (token && !session && !/\/(app|login)$/.test(c.req.path)) throw new AppError('unauthorized', 'Sign in with the access token first.'); await next(); });
  app.get(`${A}/app`, (c) => c.json({ name: config.name, version: '0.1.0', setupDone: config.setupDone, authRequired: !!token, authed: !token || session, features: config.features, publicUrl: '',
    ...(o.hosted && { hosted: true, writable: o.hosted.plan !== 'none', authed: signedIn, authRequired: true }) }));
  // What the cloud's front door answers about the account
  app.get(`${A}/account`, (c) => c.json({ email: 'you@example.com', entitled: o.hosted?.plan !== 'none', plan: o.hosted?.plan === 'none' ? 'No active plan.' : 'On. Renews January 22, 2027.', billing: o.hosted?.plan !== 'none', connections }));
  app.post(`${A}/account/tokens`, async (c) => { const { name } = await c.req.json(); connections.push({ id: `t${connections.length + 1}`, name, app: false, createdAt: Date.now(), lastUsedAt: null }); return c.json({ token: `pbk_${'x'.repeat(43)}` }, 201); });
  app.delete(`${A}/account/tokens/:id`, (c) => { connections = connections.filter((x) => x.id !== c.req.param('id')); return c.body(null, 204); });
  app.post(`${A}/account/signout`, (c) => { signedIn = false; return c.json({ ok: true }); });
  app.post(`${A}/login`, async (c) => { if ((await c.req.json()).token !== token) throw new AppError('unauthorized', 'That token is not right. Check it and try again.'); session = true; return c.json({ ok: true }); });
  app.post(`${A}/logout`, (c) => { session = false; return c.json({ ok: true }); });

  const setup = () => ({ config, presets: PRESETS, features: FEATURES, costs: o.costs === false ? null : COSTS, ...ADAPTERS, locked: ['files.adapter'], status: { storage: { state: 'ok' }, files: { state: 'ok' }, connections: { c1: { state: 'error', detail: 'mqtt://ha.lan refused the password' } } } });
  app.get(`${A}/setup`, (c) => c.json(setup()));
  app.put(`${A}/setup`, async (c) => { const { token: t, ...b } = await c.req.json(); if (t !== undefined) { token = t; session = false; } Object.assign(config, b); return c.json(setup()); });
  app.post(`${A}/setup/test`, async (c) => { const b = await c.req.json(); return c.json(b.adapter === 'postgres' ? { ok: false, message: 'db.lan did not answer on port 5432. Check the address and that the database is running.' } : { ok: true, message: 'It works.' }); });
  app.post(`${A}/setup/storage`, async (c) => { const b = await c.req.json(); config.storage = { adapter: b.adapter, options: b.options }; return c.json({ ok: true }); });
  app.post(`${A}/setup/files`, async (c) => { const b = await c.req.json(); config.files = { adapter: b.adapter, options: b.options }; return c.json({ ok: true }); });

  app.get(`${A}/summary`, async (c) => c.json(await service.summary()));
  app.get(`${A}/facets`, async (c) => c.json(await service.facets()));
  app.get(`${A}/parts`, async (c) => c.json({ parts: await service.listParts(c.req.query()) }));
  app.post(`${A}/parts`, async (c) => c.json(await service.createPart(await c.req.json(), who(c)), 201));
  app.get(`${A}/parts/:id`, async (c) => c.json(await service.getPart(id(c))));
  app.patch(`${A}/parts/:id`, async (c) => c.json(await service.updatePart(id(c), await c.req.json(), who(c))));
  app.delete(`${A}/parts/:id`, async (c) => { await service.deletePart(id(c)); return c.body(null, 204); });
  app.post(`${A}/parts/:id/use`, async (c) => c.json(await service.usePart(id(c), await c.req.json(), who(c))));
  app.post(`${A}/parts/:id/return`, async (c) => c.json(await service.returnPart(id(c), await c.req.json(), who(c))));
  app.post(`${A}/parts/:id/restock`, async (c) => c.json(await service.restock(id(c), await c.req.json(), who(c))));
  app.post(`${A}/parts/:id/consume`, async (c) => c.json(await service.consume(id(c), await c.req.json(), who(c))));
  app.post(`${A}/parts/:id/count`, async (c) => c.json(await service.count(id(c), await c.req.json(), who(c))));
  const put = async (c: Context) => { const key = `f/${++blobN}`; blobs.set(key, { data: new Uint8Array(await c.req.arrayBuffer()), type: c.req.header('Content-Type') ?? '' }); return key; };
  app.put(`${A}/parts/:id/image`, async (c) => c.json((await service.setFile(id(c), { imageKey: await put(c) })).part));
  app.delete(`${A}/parts/:id/image`, async (c) => c.json((await service.setFile(id(c), { imageKey: null })).part));
  app.put(`${A}/parts/:id/model`, async (c) => { const key = await put(c); return c.json((await service.setFile(id(c), { model: { key, format: c.req.query('format') as 'stl', match: 'uploaded', source: 'Your own file' } })).part); });
  app.delete(`${A}/parts/:id/model`, async (c) => c.json((await service.setFile(id(c), { model: null })).part));
  app.post(`${A}/parts/:id/model/find`, async (c) => c.json({ part: await service.getPart(id(c)), found: false, message: 'No 3D model was found for this part. You can still see its typical shape.' }));
  app.get(`${A}/files/*`, (c) => { const b = blobs.get(c.req.path.slice(`${A}/files/`.length)); return b ? new Response(b.data as BodyInit, { headers: { 'Content-Type': b.type } }) : c.body(null, 404); });
  app.get(`${A}/map`, async (c) => c.json({ units: await service.mapUnits() }));
  app.post(`${A}/map/units`, async (c) => c.json(await service.createMapUnit(await c.req.json()), 201));
  app.patch(`${A}/map/units/:id`, async (c) => c.json(await service.updateMapUnit(id(c), await c.req.json())));
  app.delete(`${A}/map/units/:id`, async (c) => { await service.deleteMapUnit(id(c)); return c.body(null, 204); });
  app.put(`${A}/map/units/:id/image`, async (c) => c.json((await service.setMapImage(id(c), await put(c))).unit));
  app.get(`${A}/projects`, async (c) => c.json({ projects: await service.listProjects() }));
  app.post(`${A}/projects`, async (c) => c.json(await service.createProject(await c.req.json()), 201));
  app.get(`${A}/projects/:id`, async (c) => c.json(await service.getProject(id(c))));
  app.patch(`${A}/projects/:id`, async (c) => c.json(await service.updateProject(id(c), await c.req.json())));
  app.delete(`${A}/projects/:id`, async (c) => { await service.deleteProject(id(c), { returnParts: c.req.query('returnParts') === 'true' }, who(c)); return c.body(null, 204); });
  app.post(`${A}/projects/:id/start`, async (c) => c.json(await service.startBuild(id(c), who(c))));
  app.get(`${A}/movements`, async (c) => c.json({ movements: await service.movements({ limit: Number(c.req.query('limit')) || undefined }) }));
  app.get(`${A}/lookup`, (c) => { const q = c.req.query('id') ?? '', hit = /C25804/i.test(q); return c.json({ query: q, ...(hit && /qty/i.test(q) && { scanned: { quantity: 100 } }), results: hit ? [RESISTOR] : [], failures: [] }); });
  app.get(`${A}/lookup/search`, (c) => c.json({ results: /resistor/i.test(c.req.query('q') ?? '') ? [RESISTOR, { ...RESISTOR, id: 'C22775', name: '100 ohm 0603 resistor', partNumber: '0603WAF1000T5E' }] : [] }));
  app.post(`${A}/lookup/add`, async (c) => { const b = await c.req.json(); return c.json(await service.createPart({ ...b.part, catalog: { provider: b.part.provider, id: b.part.id }, quantity: b.quantity, shelf: b.shelf, bucket: b.bucket, lowAt: b.lowAt }, who(c)), 201); });
  app.get(`${A}/library`, (c) => c.json({ installed: false, parts: 0, updatedAt: null, sources: [{ id: 'jlc-basic', label: 'JLCPCB basic parts', description: 'The most used parts.', sizeNote: 'About 5 MB.' }] }));
  app.post(`${A}/import/preview`, (c) => c.json({ rows: [{ name: 'Imported part', quantity: 4, shelf: '9', bucket: '1' }] }));
  app.post(`${A}/import`, async (c) => { for (const r of (await c.req.json()).rows) await service.createPart(r, who(c)); return c.json({ ok: true }); });
  app.get(`${A}/export.json`, async (c) => c.json(await service.exportAll()));
  app.post(`${A}/restore`, async (c) => { await service.restore(await c.req.json()); return c.json({ ok: true }); });
  app.post(`${A}/sample`, async (c) => { await seed(service, 45); return c.json({ ok: true }); });
  app.get(`${A}/events`, () => {
    let off = () => {};
    const enc = new TextEncoder();
    return new Response(new ReadableStream({
      start(s) { s.enqueue(enc.encode(': hi\n\n')); off = service.on((e: AppEvent) => { try { s.enqueue(enc.encode(`event: change\ndata: ${JSON.stringify(e)}\n\n`)); } catch { off(); } }); },
      cancel() { off(); },
    }), { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } });
  });
  if (o.webDir) app.get('*', async (c) => {
    const p = c.req.path, file = extname(p) && !p.includes('..') ? p : '/index.html';
    try { return new Response(await readFile(join(o.webDir!, file)) as BodyInit, { headers: { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' } }); } catch { return c.body(null, 404); }
  });
  let server!: ReturnType<typeof serve>;
  const port = await new Promise<number>((ok, no) => { server = serve({ fetch: app.fetch, port: o.port, hostname: '127.0.0.1' }, (i) => ok(i.port)); server.once('error', no); });
  return { service, config, url: `http://127.0.0.1:${port}`, stop: () => new Promise<void>((r) => { server.close(() => r()); (server as { closeAllConnections?(): void }).closeAllConnections?.(); }) };
}

if (process.argv[1]?.endsWith('mock.ts')) {
  const m = await startMock({ port: Number(process.env.PORT ?? 8506), parts: Number(process.env.PARTS ?? 45), long: !!process.env.LONG, setupDone: !process.env.FIRST, ...(process.env.WEB && { webDir: process.env.WEB }) });
  console.log(`Mock putback on ${m.url}`);
}
