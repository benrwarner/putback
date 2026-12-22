import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach } from 'vitest';
import type { BlobStore, CatalogPart, ConnectionDef, FoundModel, StoreDef } from '../../src/core/adapters.js';
import type { AppEvent } from '../../src/core/types.js';
import { createApp } from '../../src/server/app.js';
import type { Env } from '../../src/server/config.js';
import { silentLog } from '../../src/server/log.js';
import type { Loaders } from '../../src/server/modules.js';
import { Runtime } from '../../src/server/runtime.js';
import { copyStore } from '../../src/storage/index.js';
import { MemoryStore } from '../../src/storage/memory.js';

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
export const STEP = Buffer.from('ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n');
export const CATALOG_PART: CatalogPart = { provider: 'lcsc', id: 'C25804', name: '10k 0603 resistor', partNumber: '0603WAF1002T5E', manufacturer: 'UNI-ROYAL', description: '', category: 'resistor', package: '0603', specs: [], datasheetUrl: '', lcscId: 'C25804' };

export class MemoryBlobs implements BlobStore {
  files = new Map<string, { data: Uint8Array; contentType: string }>();
  async put(k: string, data: Uint8Array, contentType: string) { this.files.set(k, { data, contentType }); }
  async get(k: string) { return this.files.get(k) ?? null; }
  async delete(k: string) { this.files.delete(k); }
  async ping() {}
}

/** Stand-ins for the other modules. Everything they hold is kept here so tests can look inside. */
export function fakes() {
  const f = {
    stores: new Map<string, MemoryStore>(), blobs: new Map<string, MemoryBlobs>(), imported: [] as string[], opened: [] as string[],
    /** when set, opening that store fails */ down: new Set<string>(), corruptCopy: false,
    connections: [] as { options: unknown; events: AppEvent[]; stopped: boolean }[],
    found: null as Omit<FoundModel, 'fetch'> & { data: Uint8Array } | null, asked: null as unknown,
  };
  const store = (id: string): StoreDef => ({
    id, label: id === 'sqlite' ? 'SQLite' : 'Postgres', description: '', runs: 'local',
    options: id === 'sqlite' ? [{ key: 'path', label: 'File', type: 'text', default: 'partwall.db' }] : [{ key: 'url', label: 'Address', type: 'secret' }, { key: 'host', label: 'Server', type: 'text' }, { key: 'password', label: 'Password', type: 'secret' }],
    create: async (o) => {
      const key = `${id}:${o.path ?? o.url ?? o.host}`;
      f.opened.push(key);
      if (f.down.has(id)) throw new Error(`connect ECONNREFUSED with password ${o.password}`);
      if (!f.stores.has(key)) f.stores.set(key, new MemoryStore());
      return f.stores.get(key)!;
    },
  });
  const connection: ConnectionDef = {
    id: 'webhook', label: 'Webhook', description: '', runs: 'self-hosted',
    options: [{ key: 'url', label: 'Address', type: 'url', required: true }, { key: 'secret', label: 'Secret', type: 'secret' }],
    create: async (options) => {
      const c = { options, events: [] as AppEvent[], stopped: false };
      f.connections.push(c);
      return { start: async () => { if (String(options.url).includes('broken')) throw new Error('nobody home'); }, stop: async () => { c.stopped = true; }, handle: async (e) => { c.events.push(e); }, test: async () => `Sent to ${options.url} with ${options.secret}`, status: () => ({ state: 'ok' }) };
    },
  };
  const loaders: Partial<Loaders> = {
    storage: async () => ({ STORES: [store('sqlite'), store('postgres')], copyStore: async (a, b, o) => { const r = await copyStore(a, b, o); if (f.corruptCopy) await b.tx(async (t) => t.deletePart((await t.listParts())[0]!.id)); return r; } }),
    blobs: async () => ({
      BLOBS: ['disk', 's3'].map((id) => ({ id, label: id, description: '', runs: 'local' as const, options: [{ key: 'bucket', label: 'Bucket', type: 'text' as const }, { key: 'secretKey', label: 'Key', type: 'secret' as const }], create: async () => { if (f.down.has(id)) throw new Error('refused'); if (!f.blobs.has(id)) f.blobs.set(id, new MemoryBlobs()); return f.blobs.get(id)!; } })),
      copyBlobs: async (a, b, keys) => { const missing: string[] = []; for (const k of keys) { const x = await a.get(k); if (x) await b.put(k, x.data, x.contentType); else missing.push(k); } return { copied: keys.length - missing.length, missing }; },
    }),
    catalog: async () => ({
      CATALOGS: ['library', 'lcsc', 'mouser'].map((id) => ({ id, label: id, description: '', runs: 'cloud' as const, options: id === 'mouser' ? [{ key: 'apiKey', label: 'API key', type: 'secret' as const, required: true }] : [], matches: () => true, create: async () => ({ lookup: async (q: string) => (q === 'C25804' ? [{ ...CATALOG_PART, provider: id }] : []) }) })),
      Lookup: class { constructor(private p: { def: { id: string }; provider: { lookup(q: string): Promise<CatalogPart[]> } }[]) {} async lookup(q: string) { return { query: q, results: (await Promise.all(this.p.map((x) => x.provider.lookup(q)))).flat(), failures: [] }; } async search() { return { results: [CATALOG_PART], failures: [] }; } } as never,
      ...({} as object),
    }),
    models: async () => ({ MODEL_PROVIDERS: [], findModel: async (_p, part) => { f.asked = part; if (!f.found) return null; const { data, ...m } = f.found; return { ...m, fetch: async () => data }; } }),
    integrations: async () => ({ CONNECTIONS: [connection], ConnectionManager: (await import('../../src/integrations/manager.js')).ConnectionManager }),
    mcp: async () => ({ mcpHandler: () => async (req) => Response.json({ got: req.method }) }),
  };
  const traced = Object.fromEntries(Object.entries(loaders).map(([k, fn]) => [k, () => { f.imported.push(k); return (fn as () => Promise<unknown>)(); }])) as Partial<Loaders>;
  return Object.assign(f, { modules: traced });
}

const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const c of cleanup.splice(0).reverse()) await c(); });
export function tempDir() { const d = mkdtempSync(join(tmpdir(), 'pw-server-')); cleanup.push(() => rmSync(d, { recursive: true, force: true })); return d; }

export async function boot(env: Env = {}, f = fakes(), o: { patience?: number; webDir?: string } = {}) {
  const dir = env.PARTWALL_DATA_DIR ?? tempDir();
  const rt = new Runtime({ env: { PARTWALL_DATA_DIR: dir, ...env }, modules: f.modules, log: silentLog, retryMs: 20 });
  await rt.start(o.patience ?? 5000);
  cleanup.push(() => rt.stop());
  const app = createApp(rt, { webDir: o.webDir ?? join(dir, 'no-web') });
  const raw = (method: string, path: string, body?: BodyInit | object | null, headers: Record<string, string> = {}) => {
    const plain = body !== undefined && body !== null && !(body instanceof Uint8Array) && !(body instanceof FormData) && typeof body !== 'string';
    return app.fetch(new Request(`http://wall.local:8480${path}`, { method, headers: { host: 'wall.local:8480', ...(plain && { 'content-type': 'application/json' }), ...headers }, ...(body != null && { body: plain ? JSON.stringify(body) : (body as BodyInit) }) }));
  };
  const call = async (method: string, path: string, body?: BodyInit | object, headers?: Record<string, string>) => {
    const r = await raw(method, `/api/v1${path}`, body, headers), t = await r.text();
    let json: any = null; // eslint-disable-line
    try { json = JSON.parse(t); } catch { /* not json */ }
    return { status: r.status, json, text: t, headers: r.headers };
  };
  return { rt, app, dir, f, raw, call, part: async (o: object = {}) => (await call('POST', '/parts', { name: '10k resistor', category: 'resistor', quantity: 50, lowAt: 10, shelf: '2', bucket: '14', ...o })).json };
}
