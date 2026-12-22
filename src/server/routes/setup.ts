import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Hono } from 'hono';
import type { AdapterDef, Options } from '../../core/adapters.js';
import { FEATURES, PRESETS, type CostReport } from '../../core/features.js';
import { AppError } from '../../core/types.js';
import type { AppEnv } from '../app.js';
import { SET, maskOptions, redact, resolveOptions, unmaskOptions } from '../config.js';
import { message } from '../log.js';
import type { Kind, Runtime } from '../runtime.js';
import { cloudConnect, cloudPreview, moveFiles, moveStorage, readJson, setupPatch, setupTest, tidy } from '../schemas.js';
import { bringHome, moveToCloud, preview } from '../transfer.js';
import { startSession } from '../session.js';
import { withTimeout } from '../util.js';
import { ROOT } from '../web.js';

const show = (d: AdapterDef<never, never>) => ({ id: d.id, label: d.label, description: d.description, runs: d.runs, options: d.options });
const costs = (): CostReport | null => {
  const f = ['dist/server/core/costs.json', 'src/core/costs.json'].map((p) => join(ROOT, p)).find((p) => existsSync(p));
  try { return f ? (JSON.parse(readFileSync(f, 'utf8')) as CostReport) : null; } catch { return null; }
};

/** Adapters of a feature that is off are not listed: listing them would mean loading them. Turning it on answers with the list. */
async function describe(rt: Runtime) {
  const c = rt.config, f = c.features;
  const list = async (kind: Kind, on = true) => (on ? ((await rt.defs(kind)) as unknown as AdapterDef<never, never>[]) : []);
  const [stores, files, catalogs, connections, importers] = await Promise.all([list('store'), list('files'), list('catalog', f.lookup), list('connection', f.connections), list('importer')]);
  const mask = (defs: AdapterDef<never, never>[], id: string, o: Options) => maskOptions(defs.find((d) => d.id === id) as never, o);
  return {
    config: {
      setupDone: c.setupDone, name: c.name, features: f, token: rt.auth.required ? SET : null,
      cloud: c.cloud ? { url: c.cloud.url, online: rt.cloud?.online ?? false } : null,
      storage: { adapter: c.storage.adapter, options: mask(stores, c.storage.adapter, c.storage.options) },
      files: { adapter: c.files.adapter, options: mask(files, c.files.adapter, c.files.options) },
      catalogs: Object.fromEntries(Object.entries(c.catalogs).map(([id, x]) => [id, { enabled: x.enabled, options: mask(catalogs, id, x.options) }])),
      connections: c.connections.map((x) => ({ ...x, options: mask(connections, x.adapter, x.options) })),
    },
    presets: PRESETS, features: FEATURES, costs: costs(),
    stores: stores.map(show), files: files.map(show), catalogs: catalogs.map(show), connections: connections.map(show), importers: importers.map(show),
    locked: [...rt.env.locked.keys()], status: await rt.status(),
  };
}

export function setupRoutes(api: Hono<AppEnv>, rt: Runtime) {
  api.get('/setup', async (c) => c.json(await describe(rt)));
  api.put('/setup', async (c) => {
    const p = tidy(await readJson(c.req.raw, setupPatch));
    await rt.update(p as Parameters<Runtime['update']>[0]);
    // Whoever just set the token should not be locked out by it
    if (p.token && rt.auth.required) startSession(c, rt);
    return c.json(await describe(rt));
  });
  api.post('/setup/cloud', async (c) => {
    await rt.connectCloud(await readJson(c.req.raw, cloudConnect));
    return c.json(await describe(rt));
  });
  api.delete('/setup/cloud', async (c) => { await rt.disconnectCloud(); return c.json(await describe(rt)); });
  api.post('/setup/cloud/preview', async (c) => {
    const { url, token } = await readJson(c.req.raw, cloudPreview);
    return c.json(await preview(rt, url && token ? { url, token } : null));
  });
  api.post('/setup/cloud/move', async (c) => {
    const moved = await moveToCloud(rt, await readJson(c.req.raw, cloudConnect));
    return c.json({ moved, ...(await describe(rt)) });
  });
  api.post('/setup/cloud/home', async (c) => {
    const moved = await bringHome(rt);
    return c.json({ moved, ...(await describe(rt)) });
  });
  api.post('/setup/storage', async (c) => {
    const copied = await rt.switchStorage(tidy(await readJson(c.req.raw, moveStorage)));
    return c.json({ copied, ...(await describe(rt)) });
  });
  api.post('/setup/files', async (c) => {
    const copied = await rt.switchFiles(await readJson(c.req.raw, moveFiles));
    return c.json({ copied, ...(await describe(rt)) });
  });

  api.post('/setup/test', async (c) => {
    const { kind, adapter, options, id } = await readJson(c.req.raw, setupTest);
    if (kind === 'connection') rt.feature('connections');
    if (kind === 'catalog') rt.feature(adapter === 'library' ? 'library' : 'lookup');
    const def = await rt.def(kind, adapter), conf = rt.config;
    const conn = conf.connections.find((x) => x.id === id && x.adapter === adapter);
    const saved = { store: conf.storage.adapter === adapter ? conf.storage.options : undefined, files: conf.files.adapter === adapter ? conf.files.options : undefined, connection: conn?.options, catalog: conf.catalogs[adapter]?.options, importer: undefined }[kind];
    const given = unmaskOptions(options, saved, def as AdapterDef<unknown>);
    try { return c.json({ ok: true, message: await withTimeout(tryOut(rt, kind, adapter, resolveOptions(def as AdapterDef<unknown>, given)), 25_000, def.label) }); } catch (e) {
      return c.json({ ok: false, message: redact(message(e), def as AdapterDef<unknown>, given) });
    }
  });
}

async function tryOut(rt: Runtime, kind: 'store' | 'files' | 'connection' | 'catalog' | 'importer', id: string, o: Options): Promise<string> {
  const ctx = rt.adapterContext();
  if (kind === 'store') {
    const s = await rt.openStore(id, o, { init: false, resolved: true });
    await s.close();
    return 'Connected. putback can use this.';
  }
  if (kind === 'files') { const b = await rt.openFiles(id, o); await b.close?.(); return 'Connected. putback can keep files here.'; }
  if (kind === 'connection') {
    const x = await (await rt.def('connection', id)).create(o, rt.connectionContext());
    try { await x.start(); return await x.test(); } finally { await x.stop().catch(() => {}); }
  }
  if (kind === 'importer') { const n = (await (await rt.def('importer', id)).create(o, ctx).then((i) => i.preview())).length; return `Connected. ${n} part${n === 1 ? '' : 's'} found.`; }
  const p = await (await rt.def('catalog', id)).create(o, ctx);
  if (p.search) { const r = await p.search('10k resistor', 1); if (!r.length) throw new AppError('unavailable', 'It answered, but found nothing for "10k resistor".'); return `Connected. It found ${r[0]!.name}.`; }
  await p.lookup('C25804');
  return 'Connected.';
}
