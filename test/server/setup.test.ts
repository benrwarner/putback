import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SET, maskOptions, readEnv, redact } from '../../src/server/config.js';
import { silentLog } from '../../src/server/log.js';
import { Runtime } from '../../src/server/runtime.js';
import { CATALOG_PART, PNG, STEP, boot, fakes, tempDir } from './helpers.js';

const hook = (o: object = {}) => ({ id: 'h1', adapter: 'webhook', label: 'My hook', enabled: true, options: { url: 'http://n8n.local/x', secret: 'hush-hush' }, ...o });
const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10)); expect(ok()).toBe(true); };
const disk = (dir: string) => JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8'));

describe('first start', () => {
  it('needs no settings and shows the setup screen', async () => {
    const { call, dir } = await boot();
    const s = (await call('GET', '/setup')).json;
    expect(s.config).toMatchObject({ setupDone: false, name: 'Partwall', storage: { adapter: 'sqlite' }, files: { adapter: 'disk' } });
    expect(s.config.features).toMatchObject({ mcp: true, photos: true, models3d: false });
    expect(s.stores.map((x: any) => x.id)).toEqual(['sqlite', 'postgres']); expect(s.stores[0]).not.toHaveProperty('create');
    expect(s.status.storage.state).toBe('ok'); expect(s.locked).toEqual([]); expect(s.importers.map((x: any) => x.id)).toEqual(['csv', 'homebox', 'inventree']);
    expect(existsSync(join(dir, 'config.json'))).toBe(false); // nothing is fixed until you choose
    expect((await call('PUT', '/setup', { setupDone: true, name: 'Bench' })).json.config).toMatchObject({ setupDone: true, name: 'Bench' });
    expect(disk(dir)).toMatchObject({ setupDone: true, name: 'Bench' });
  });
  it('takes the preset from the environment', async () => {
    expect((await boot({ PARTWALL_PRESET: 'light' })).rt.config.features).toMatchObject({ mcp: true, live: false, photos: false });
    expect((await boot({ PARTWALL_PRESET: 'huge' })).rt.config.features.photos).toBe(true);
  });
  it('refuses to start over when the config file is damaged', async () => {
    const dir = tempDir(); writeFileSync(join(dir, 'config.json'), '{oops');
    await expect(new Runtime({ env: { PARTWALL_DATA_DIR: dir }, log: silentLog, modules: fakes().modules }).start()).rejects.toThrow(/not readable JSON/);
  });
});

describe('features', () => {
  it('imports nothing for what is off, and answers 403 or 404', async () => {
    const { call, raw, part, f, rt } = await boot({ PARTWALL_PRESET: 'light', PARTWALL_FEATURES: '-mcp' });
    const p = await part();
    await call('POST', `/parts/${p.id}/use`, { quantity: 1 }); await call('GET', '/summary'); await raw('GET', '/healthz'); await call('DELETE', `/parts/${(await part()).id}`);
    const off: [string, string, object?][] = [
      ['GET', '/events'], ['PUT', `/parts/${p.id}/image`], ['DELETE', `/parts/${p.id}/image`], ['PUT', `/parts/${p.id}/model?format=stl`], ['DELETE', `/parts/${p.id}/model`], ['POST', `/parts/${p.id}/model/find`],
      ['GET', '/files/images/a.png'], ['GET', '/files/models/a.stl'], ['GET', '/lookup?id=C1'], ['GET', '/lookup/search?q=x'], ['POST', '/lookup/add', {}], ['GET', '/library'], ['POST', '/library/install', { source: 'x' }], ['DELETE', '/library'],
      ['POST', '/setup/test', { kind: 'connection', adapter: 'webhook', options: {} }], ['POST', '/setup/test', { kind: 'catalog', adapter: 'lcsc', options: {} }],
    ];
    for (const [m, path, body] of off) { const r = await call(m, path, body); expect(r.status, `${m} ${path}`).toBe(403); expect(r.json.error.code).toBe('feature_off'); }
    expect((await raw('GET', '/metrics')).status).toBe(404); expect((await raw('POST', '/mcp', {})).status).toBe(404);
    expect([...rt.loaded]).toEqual(['storage']); expect([...new Set(f.imported)]).toEqual(['storage']);
    // even the settings page does not load what is off
    const s = (await call('GET', '/setup')).json;
    expect(s.connections).toEqual([]); expect(s.catalogs).toEqual([]);
    expect([...new Set(f.imported)].sort()).toEqual(['blobs', 'storage']);
  });

  it('turns on and off while running', async () => {
    const { call, raw, part, rt, f } = await boot({ PARTWALL_PRESET: 'light' });
    const p = await part();
    expect((await call('PUT', `/parts/${p.id}/image`, PNG)).status).toBe(403);
    const on = await call('PUT', '/setup', { features: { photos: true, lookup: true, connections: true, metrics: true, live: true }, connections: [hook()] });
    expect(on.json.connections.map((x: any) => x.id)).toEqual(['webhook']); expect(on.json.status.connections.h1.state).toBe('ok');
    expect((await call('PUT', `/parts/${p.id}/image`, PNG)).status).toBe(200);
    expect((await call('GET', '/lookup?id=C25804')).json.results).toHaveLength(1);
    expect(await (await raw('GET', '/metrics')).text()).toContain('partwall');
    await call('POST', `/parts/${p.id}/use`, { quantity: 1 });
    await until(() => f.connections[0]!.events.some((e) => e.type === 'movement'));

    const r = await call('PUT', '/setup', { features: { photos: false, lookup: false, connections: false, live: false } });
    expect(r.status).toBe(200); expect(rt.lookup).toBeNull(); expect(rt.connections).toBeNull(); expect(f.connections[0]!.stopped).toBe(true);
    expect((await call('GET', '/lookup?id=C25804')).status).toBe(403);
    // connection details survive, masked, for when it is turned on again
    expect(r.json.config.connections[0].options).toEqual({ url: SET, secret: SET });
    await call('PUT', '/setup', { features: { connections: true }, connections: r.json.config.connections });
    expect(f.connections[1]!.options).toEqual({ url: 'http://n8n.local/x', secret: 'hush-hush' });
  });
});

describe('secrets and fixed settings', () => {
  it('never sends a secret to the browser and keeps it when "__set__" comes back', async () => {
    const { call, dir, f } = await boot();
    const first = await call('PUT', '/setup', { connections: [hook()], catalogs: { mouser: { enabled: true, options: { apiKey: 'mouser-key' } } } });
    expect(first.text).not.toContain('hush-hush'); expect(first.text).not.toContain('mouser-key');
    expect(first.json.config.connections[0].options).toEqual({ url: 'http://n8n.local/x', secret: SET });
    const { connections, catalogs } = first.json.config;
    await call('PUT', '/setup', { connections: [{ ...connections[0], label: 'Renamed' }], catalogs });
    expect(disk(dir)).toMatchObject({ connections: [{ label: 'Renamed', options: { secret: 'hush-hush' } }], catalogs: { mouser: { options: { apiKey: 'mouser-key' } } } });
    expect(f.connections).toHaveLength(1); // a new label does not restart it
    await call('PUT', '/setup', { connections: [{ ...connections[0], options: { url: 'http://n8n.local/y', secret: SET } }] });
    expect(f.connections[1]!.options).toEqual({ url: 'http://n8n.local/y', secret: 'hush-hush' }); expect(f.connections[0]!.stopped).toBe(true);
    // a secret does not follow into a different, new connection
    const stolen = await call('PUT', '/setup', { connections: [hook({ id: 'other', options: { url: 'http://x', secret: SET } })] });
    expect(stolen.status).toBe(200); expect(disk(dir).connections[0].options).toEqual({ url: 'http://x' });
    // passwords inside addresses count as secrets too
    expect(maskOptions({ options: [{ key: 'url', label: '', type: 'url' }] } as never, { url: 'mqtt://me:pw@host' }).url).toBe(SET);
    expect(redact('failed for postgres://me:pw@host/db', undefined, {})).toBe('failed for postgres://me:***@host/db');
  });

  it('checks settings before saving them', async () => {
    const { call, dir } = await boot();
    expect((await call('PUT', '/setup', { connections: [hook({ options: {} })] })).json.error.message).toBe('Webhook needs "Address".');
    expect((await call('PUT', '/setup', { catalogs: { mouser: { enabled: true, options: {} } } })).status).toBe(400);
    expect((await call('PUT', '/setup', { connections: [hook({ adapter: 'fax' })] })).json.error.message).toContain('no "fax" adapter');
    expect((await call('PUT', '/setup', { features: { teleport: true } })).status).toBe(400);
    expect((await call('PUT', '/setup', { connections: [hook(), hook()] })).status).toBe(400);
    expect(existsSync(join(dir, 'config.json'))).toBe(false);
    // one that cannot start does not take anything down
    const r = await call('PUT', '/setup', { connections: [hook({ options: { url: 'http://broken' } })] });
    expect(r.json.status.connections.h1).toMatchObject({ state: 'error', detail: 'nobody home' }); expect((await call('GET', '/parts')).status).toBe(200);
  });

  it('lets the environment win and says so', async () => {
    const secret = join(tempDir(), 'pw'); writeFileSync(secret, 'from-file\n');
    const { call, dir, rt } = await boot({ PARTWALL_NAME: 'Workshop', PARTWALL_FEATURES: '+metrics,-photos', PARTWALL_STORAGE: 'postgres', PARTWALL_STORAGE_HOST: 'db', PARTWALL_STORAGE_PASSWORD_FILE: secret, PARTWALL_CATALOG_MOUSER_API_KEY: 'env-key', PARTWALL_TOKEN: 'environment-token' });
    const auth = { authorization: 'Bearer environment-token' }, s = await call('GET', '/setup', undefined, auth);
    expect(s.json.locked.sort()).toEqual(['catalogs.mouser.options.apiKey', 'features.metrics', 'features.photos', 'name', 'storage.adapter', 'storage.options.host', 'storage.options.password', 'token']);
    expect(rt.config.storage).toEqual({ adapter: 'postgres', options: { host: 'db', password: 'from-file' } });
    expect(rt.config.catalogs.mouser).toEqual({ enabled: true, options: { apiKey: 'env-key' } });
    expect(s.text).not.toContain('from-file'); expect(s.text).not.toContain('env-key');
    const put = (b: object) => call('PUT', '/setup', b, auth);
    const no = await put({ name: 'Other' });
    expect(no.status).toBe(409); expect(no.json.error.message).toContain('PARTWALL_NAME');
    for (const b of [{ features: { photos: true } }, { token: 'something-new' }, { catalogs: { mouser: { enabled: true, options: { apiKey: 'mine' } } } }]) expect((await put(b)).status).toBe(409);
    expect((await call('POST', '/setup/storage', { adapter: 'sqlite', options: {}, copy: false }, auth)).status).toBe(409);
    // sending everything back unchanged is fine, and env values are not written to disk
    expect((await put({ name: 'Workshop', features: s.json.config.features, catalogs: s.json.config.catalogs, token: SET, setupDone: true })).status).toBe(200);
    const text = readFileSync(join(dir, 'config.json'), 'utf8');
    for (const x of ['env-key', 'from-file', 'environment-token', 'Workshop']) expect(text).not.toContain(x);
  });

  it('reads database addresses', () => {
    const at = (u: string) => readEnv({ PARTWALL_DATABASE_URL: u }, silentLog).storage!.adapter;
    expect([at('postgres://a/b'), at('postgresql://a/b'), at('mysql://a/b'), at('libsql://a'), at('file:/x/p.db')]).toEqual(['postgres', 'postgres', 'mysql', 'libsql', 'sqlite']);
    expect(() => at('oracle://a')).toThrow(/must start with/);
    expect(() => readEnv({ PARTWALL_TOKEN_FILE: '/nope' }, silentLog)).toThrow(/could not be read/);
  });
});

describe('testing a setting', () => {
  it('says what works and what does not, without leaking secrets', async () => {
    const f = fakes(); const { call, rt } = await boot({}, f);
    const t = (b: object) => call('POST', '/setup/test', b);
    expect((await t({ kind: 'store', adapter: 'postgres', options: { host: 'db' } })).json).toMatchObject({ ok: true });
    f.down.add('postgres');
    const r = await t({ kind: 'store', adapter: 'postgres', options: { host: 'db', password: 'super-secret' } });
    expect(r.json.ok).toBe(false); expect(r.json.message).toContain('ECONNREFUSED'); expect(r.text).not.toContain('super-secret');
    expect((await t({ kind: 'files', adapter: 's3', options: {} })).json.ok).toBe(true);
    expect((await t({ kind: 'store', adapter: 'nope', options: {} })).status).toBe(400);
    await call('PUT', '/setup', { connections: [hook()] });
    const c = await t({ kind: 'connection', adapter: 'webhook', id: 'h1', options: { url: 'http://n8n.local/new', secret: SET } });
    expect(c.json).toEqual({ ok: true, message: 'Sent to http://n8n.local/new with hush-hush' });
    const other = await t({ kind: 'connection', adapter: 'webhook', id: 'h1', options: { url: 'http://new', secret: SET } });
    expect(other.status).toBe(400); expect(other.text).toContain('enter the password or token again');
    expect(f.connections.at(-1)!.stopped).toBe(true); expect(rt.config.storage.adapter).toBe('sqlite');
    expect((await t({ kind: 'connection', adapter: 'webhook', options: { url: 'http://broken' } })).json).toEqual({ ok: false, message: 'nobody home' });
  });
});

describe('moving to another place', () => {
  it('copies, checks and switches, leaving the old store as it was', async () => {
    const { call, part, f, dir, rt } = await boot();
    const p = await part(); await call('POST', `/parts/${p.id}/use`, { quantity: 3 });
    const old = f.stores.get('sqlite:partwall.db')!, before = JSON.stringify(await old.tx((t) => t.listParts()));
    let resets = 0; rt.service.on((e) => { if (e.type === 'reset') resets++; });
    const r = await call('POST', '/setup/storage', { adapter: 'postgres', options: { url: 'postgres://u:pw@db/partwall' }, copy: true });
    expect(r.status).toBe(200); expect(r.json.copied).toEqual({ parts: 1, projects: 0 }); expect(r.text).not.toContain('pw@'); expect(resets).toBe(1);
    expect(disk(dir).storage.adapter).toBe('postgres');
    await call('POST', `/parts/${p.id}/use`, { quantity: 1 });
    expect((await call('GET', `/parts/${p.id}`)).json.inUse).toBe(4); expect((await call('GET', '/movements')).json.movements).toHaveLength(3);
    expect(JSON.stringify(await old.tx((t) => t.listParts()))).toBe(before);
    expect((await call('POST', '/setup/storage', { adapter: 'postgres', options: { url: SET }, copy: false })).status).toBe(409);
    // going back without copying finds the old inventory; copying onto it needs a clear yes
    expect((await call('POST', '/setup/storage', { adapter: 'sqlite', options: {}, copy: true })).json.error.code).toBe('conflict');
    expect((await call('POST', '/setup/storage', { adapter: 'sqlite', options: {}, copy: false })).status).toBe(200);
    expect((await call('GET', `/parts/${p.id}`)).json.inUse).toBe(3);
  });

  it('stays put when the target is down, the copy is wrong or the settings cannot be saved', async () => {
    const f = fakes(), { call, part, rt } = await boot({}, f); await part();
    const go = () => call('POST', '/setup/storage', { adapter: 'postgres', options: { host: 'db' }, copy: true, overwrite: true });
    f.down.add('postgres'); expect((await go()).status).toBe(503); f.down.clear();
    f.corruptCopy = true; const r = await go(); expect(r.status).toBe(503); expect(r.json.error.message).toContain('nothing was switched'); f.corruptCopy = false;
    mkdirSync(join(rt.env.dataDir, 'config.json')); expect((await go()).json.error.message).toContain('nothing was switched');
    expect(rt.config.storage.adapter).toBe('sqlite'); expect((await call('GET', '/parts')).json.parts).toHaveLength(1); expect((await part()).id).toBeTruthy();
  });

  it('holds changes back while copying, so none is lost', async () => {
    const f = fakes(), { call, part } = await boot({}, f); const p = await part();
    const [sw, ...uses] = await Promise.all([call('POST', '/setup/storage', { adapter: 'postgres', options: { host: 'db' }, copy: true }), ...Array.from({ length: 20 }, () => call('POST', `/parts/${p.id}/use`, { quantity: 1 }))]);
    expect(sw!.status).toBe(200); expect(uses.every((u) => u.status === 200)).toBe(true);
    expect((await call('GET', `/parts/${p.id}`)).json.inUse).toBe(20);
  });

  it('moves photos and models', async () => {
    const { call, raw, part, f } = await boot(); const p = await part();
    const key = (await call('PUT', `/parts/${p.id}/image`, PNG)).json.imageKey;
    f.down.add('s3'); expect((await call('POST', '/setup/files', { adapter: 's3', options: { bucket: 'b' }, copy: true })).status).toBe(503); f.down.clear();
    expect((await call('POST', '/setup/files', { adapter: 's3', options: { bucket: 'b', secretKey: 'k3y' }, copy: true })).json.copied).toBe(1);
    expect([...f.blobs.get('s3')!.files.keys()]).toEqual([key]); expect(f.blobs.get('disk')!.files.size).toBe(1);
    expect((await raw('GET', `/api/v1/files/${key}`)).status).toBe(200);
  });
});

describe('when something is down', () => {
  it('serves setup and health while the store is unreachable, and recovers by itself', async () => {
    const f = fakes(); f.down.add('sqlite');
    const { call, raw, rt } = await boot({}, f, { patience: 50 });
    const h = await raw('GET', '/healthz'); expect(h.status).toBe(503);
    const s = (await call('GET', '/setup')).json; expect(s.status.storage).toMatchObject({ state: 'error' }); expect(s.status.storage.detail).toContain('SQLite could not be opened');
    const r = await call('GET', '/parts'); expect(r.status).toBe(503); expect(r.json.error.message).toContain('keeps trying');
    expect((await call('GET', '/app')).status).toBe(200);
    expect((await call('POST', '/setup/storage', { adapter: 'postgres', options: { host: 'db' }, copy: true })).status).toBe(503);
    f.down.clear(); await until(() => !!rt.db.get());
    expect((await raw('GET', '/healthz')).status).toBe(200); expect((await call('GET', '/parts')).status).toBe(200);
  });
  it('can be pointed at another store while the first stays down', async () => {
    const f = fakes(); f.down.add('sqlite'); const { call, part } = await boot({}, f, { patience: 50 });
    expect((await call('POST', '/setup/storage', { adapter: 'postgres', options: { host: 'db' }, copy: false })).status).toBe(200);
    expect((await part()).available).toBe(50);
    const n = f.opened.length; await new Promise((r) => setTimeout(r, 150)); expect(f.opened.length).toBe(n); // stopped retrying
  });
  it('keeps the inventory going when files are unreachable', async () => {
    const f = fakes(); f.down.add('disk'); const { call, part } = await boot({}, f); const p = await part();
    expect((await call('PUT', `/parts/${p.id}/image`, PNG)).status).toBe(503);
    f.down.clear(); expect((await call('PUT', `/parts/${p.id}/image`, PNG)).status).toBe(200);
  });
});

describe('catalog and 3D', () => {
  it('adds a looked-up part, and stores a found model with its source and license', async () => {
    const f = fakes(), { call, raw } = await boot({ PARTWALL_PRESET: 'full' }, f);
    expect((await call('GET', '/lookup?id=')).status).toBe(400);
    expect((await call('GET', '/lookup?id=C25804')).json.results.map((r: any) => r.provider)).toEqual(['library', 'lcsc']);
    expect((await call('GET', '/lookup/search?q=10k')).json.results).toHaveLength(1);
    f.found = { format: 'step', match: 'package', source: 'KiCad', sourceUrl: 'https://gitlab.com/kicad', license: 'CC-BY-SA 4.0', data: STEP };
    const p = await call('POST', '/lookup/add', { part: CATALOG_PART, quantity: 100, shelf: '1', bucket: '4', withModel: true });
    expect(p.status).toBe(201); expect(p.json).toMatchObject({ name: '10k 0603 resistor', quantity: 100, catalog: { provider: 'lcsc', id: 'C25804' }, model: { format: 'step', match: 'package', source: 'KiCad', license: 'CC-BY-SA 4.0' } });
    expect(f.asked).toMatchObject({ lcscId: 'C25804', package: '0603' });
    expect((await raw('GET', `/api/v1/files/${p.json.model.key}`)).headers.get('content-type')).toBe('model/step');
    const again = await call('POST', `/parts/${p.json.id}/model/find`, {});
    expect(again.json.found).toBe(true); expect(again.json.message).toContain('not this exact part'); expect(f.blobs.get('disk')!.files.size).toBe(1);
    f.found = null; expect((await call('POST', `/parts/${p.json.id}/model/find`, {})).json).toMatchObject({ found: false });
    f.found = { format: 'step', match: 'exact', source: 'X', data: Buffer.from('<html>sorry') };
    expect((await call('POST', `/parts/${p.json.id}/model/find`, {})).status).toBe(400); expect(f.blobs.get('disk')!.files.size).toBe(1);
    expect((await call('POST', '/lookup/add', { part: { id: 'x' } })).status).toBe(400);
  });
  it('still adds the part when its picture is refused', async () => {
    const { call } = await boot();
    const p = await call('POST', '/lookup/add', { part: { ...CATALOG_PART, imageUrl: 'http://127.0.0.1:1/x.png' }, quantity: 1 });
    expect(p.status).toBe(201); expect(p.json.imageKey).toBeNull();
  });
});

describe('live updates', () => {
  it('delivers a movement, and closes when switched off', async () => {
    const { call, raw, part, rt } = await boot(); const p = await part();
    const r = await raw('GET', '/api/v1/events'); expect(r.headers.get('content-type')).toContain('text/event-stream');
    const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader(); let text = '';
    const read = async (what: string) => { while (!text.includes(what)) { const x = await reader.read(); if (x.done) return false; text += x.value; } return true; };
    await read('connected');
    await call('POST', `/parts/${p.id}/use`, { quantity: 2 }, { 'x-partwall-actor': 'Claude' });
    expect(await read('\n\n')).toBe(true); expect(await read('"kind":"used"')).toBe(true);
    expect(text).toContain('event: change\ndata: {"type":"movement"'); expect(text).toContain('"actor":"Claude"');
    expect(rt.events.size).toBe(1);
    await call('PUT', '/setup', { features: { live: false } });
    expect(await read('never')).toBe(false); expect(rt.events.size).toBe(0);
  });
  it('lets go of a page that closed', async () => {
    const { raw, rt } = await boot(); const r = await raw('GET', '/api/v1/events');
    expect(rt.events.size).toBe(1); await r.body!.cancel(); expect(rt.events.size).toBe(0);
  });
});

describe('plugins', () => {
  it('registers good ones and skips broken ones', async () => {
    const dir = tempDir(); mkdirSync(join(dir, 'plugins'));
    writeFileSync(join(dir, 'plugins', 'a.mjs'), `export default { kind: 'importer', def: { id: 'mine', label: 'Mine', description: '', runs: 'local', options: [], create: async () => ({ preview: async () => [{ name: 'Bolt', quantity: 3 }] }) } };`);
    writeFileSync(join(dir, 'plugins', 'b.mjs'), 'throw new Error("boom")'); writeFileSync(join(dir, 'plugins', 'c.mjs'), 'export default 5');
    const { call } = await boot({ PARTWALL_DATA_DIR: dir });
    expect((await call('GET', '/setup')).json.importers.map((x: any) => x.id)).toContain('mine');
    expect((await call('POST', '/import/preview', { adapter: 'mine' })).json.rows).toEqual([{ name: 'Bolt', quantity: 3 }]);
    expect((await call('POST', '/setup/test', { kind: 'importer', adapter: 'mine', options: {} })).json).toEqual({ ok: true, message: 'Connected. 1 part found.' });
  });
});
