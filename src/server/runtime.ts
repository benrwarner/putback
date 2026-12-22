import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AdapterDef, BlobDef, BlobStore, CatalogDef, CatalogPart, CatalogProvider, ConnectionContext, ConnectionDef, ImporterDef, Logger, ModelDef, ModelProvider, Options, Store, StoreDef } from '../core/adapters.js';
import { FEATURE_IDS, type FeatureId, type Features } from '../core/features.js';
import { InventoryService, type Who } from '../core/service.js';
import { AppError, type ModelRef, type PartInput, type PartView } from '../core/types.js';
import { Auth, hashToken } from './auth.js';
import { SET, loadStored, optionsForUrl, overlay, readEnv, redact, resolveOptions, saveStored, unmaskOptions, type AppConfig, type Env, type EnvConfig, type Placement, type StoredConfig } from './config.js';
import { SwitchableStore } from './db.js';
import { EventHub } from './events.js';
import { MAX_MODEL, checkModel, fetchImage, newKey, typeOf } from './files.js';
import { consoleLog, message } from './log.js';
import type { ConnectionManager, Loaders, Lookup, ModuleName, Modules } from './modules.js';
import { Gate, withTimeout } from './util.js';

const LOADERS: Loaders = {
  storage: () => import('../storage/index.js'),
  blobs: () => import('../blobs/index.js'),
  catalog: () => import('../catalog/index.js'),
  library: () => import('../catalog/library.js'),
  models: () => import('../models/index.js'),
  integrations: () => import('../integrations/index.js'),
  importers: async () => {
    const [csv, homebox, inventree] = await Promise.all([import('../integrations/csv.js'), import('../integrations/homebox.js'), import('../integrations/inventree.js')]);
    return { IMPORTERS: [csv.csvImporter, homebox.homeboxImporter, inventree.inventreeImporter], toCsv: csv.toCsv, parseCsv: csv.parseCsv };
  },
  metrics: () => import('../integrations/metrics.js'),
  mcp: () => import('../mcp/index.js'),
};
export interface Defs { store: StoreDef; files: BlobDef; connection: ConnectionDef; catalog: CatalogDef; model: ModelDef; importer: ImporterDef }
export type Kind = keyof Defs;
const HOME: Record<Kind, { module: ModuleName; pick(m: never): AdapterDef<never, never>[] }> = {
  store: { module: 'storage', pick: (m: Modules['storage']) => m.STORES as never },
  files: { module: 'blobs', pick: (m: Modules['blobs']) => m.BLOBS as never },
  connection: { module: 'integrations', pick: (m: Modules['integrations']) => m.CONNECTIONS as never },
  importer: { module: 'importers', pick: (m: Modules['importers']) => m.IMPORTERS as never },
  catalog: { module: 'catalog', pick: (m: Modules['catalog']) => m.CATALOGS as never },
  model: { module: 'models', pick: (m: Modules['models']) => m.MODEL_PROVIDERS as never },
};
export interface Status { state: string; detail?: string }
export interface SetupPatch {
  name?: string; features?: Partial<Features>; catalogs?: Record<string, { enabled: boolean; options?: Options }>;
  connections?: { id?: string; adapter: string; label?: string; enabled?: boolean; options?: Options }[];
  token?: string | null; setupDone?: boolean;
}
export interface RuntimeOptions { env?: Env; modules?: Partial<Loaders>; log?: Logger; retryMs?: number }

export class Runtime {
  readonly log: Logger;
  readonly env: EnvConfig;
  readonly db = new SwitchableStore();
  readonly service = new InventoryService(this.db);
  readonly events = new EventHub(this.service);
  /** Modules imported so far. A feature that never ran must not show up here. */
  readonly loaded = new Set<ModuleName>();
  config!: AppConfig;
  auth!: Auth;
  lookup: Lookup | null = null;
  connections: ConnectionManager | null = null;

  private stored!: StoredConfig;
  private loaders: Loaders;
  private plugins: { [K in Kind]: Defs[K][] } = { store: [], files: [], connection: [], catalog: [], model: [], importer: [] };
  private storeStatus: Status = { state: 'connecting' };
  private retry: NodeJS.Timeout | undefined;
  private retryMs: number;
  private attempt = 0;
  private blobs: Promise<BlobStore> | null = null;
  private blobStatus: Status = { state: 'ok', detail: 'Not in use' };
  private fileGate = new Gate();
  private changes = new Gate();
  private models: ModelProvider[] | null = null;
  private active = { lookup: '', files: '', connections: '', manager: '' };
  private background = new Set<Promise<unknown>>();
  private stopped = false;
  get stopping() { return this.stopped; }

  constructor(o: RuntimeOptions = {}) {
    this.log = o.log ?? consoleLog;
    this.env = readEnv(o.env ?? process.env, this.log);
    this.loaders = { ...LOADERS, ...o.modules };
    this.retryMs = o.retryMs ?? 1000;
  }

  /* ---------- modules and adapters ---------- */
  async load<K extends ModuleName>(name: K): Promise<Modules[K]> { this.loaded.add(name); return this.loaders[name](); }
  async defs<K extends Kind>(kind: K): Promise<Defs[K][]> {
    const h = HOME[kind], builtIn = h.pick((await this.load(h.module)) as never) as unknown as Defs[K][];
    return [...builtIn, ...this.plugins[kind].filter((p) => !builtIn.some((b) => b.id === p.id))];
  }
  async def<K extends Kind>(kind: K, id: string): Promise<Defs[K]> {
    const all = await this.defs(kind), d = all.find((x) => x.id === id);
    if (!d) throw new AppError('invalid', `There is no "${id}" adapter. Choose one of: ${all.map((x) => x.id).join(', ')}.`);
    return d;
  }
  private async loadPlugins() {
    const dir = join(this.env.dataDir, 'plugins');
    if (!existsSync(dir)) return;
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.mjs')).sort()) {
      try {
        const p = ((await import(pathToFileURL(join(dir, f)).href)) as { default?: { kind?: Kind; def?: Defs[Kind] } }).default;
        if (!p?.kind || !Object.hasOwn(this.plugins, p.kind) || !p.def?.id || typeof p.def.create !== 'function') throw new Error('it must default-export { kind, def }');
        (this.plugins[p.kind] as Defs[Kind][]).push({ ...p.def, options: p.def.options ?? [] });
        this.log.info(`Plugin ${f} added ${p.kind} "${p.def.id}"`);
      } catch (e) { this.log.warn(`Plugin ${f} was skipped: ${message(e)}`); }
    }
  }
  adapterContext() { return { dataDir: this.env.dataDir, log: this.log }; }
  connectionContext(): ConnectionContext { return { ...this.adapterContext(), service: this.service, publicUrl: this.publicUrl(), appName: this.config.name }; }
  /** '' when nobody told us; a guessed address in a notification would be a dead link. */
  publicUrl() { return this.env.publicUrl; }

  /* ---------- life ---------- */
  /** Resolves once everything is open, or after `patience` ms: whatever is slow carries on in the background. */
  async start(patience = 5000) {
    this.stored = loadStored(this.env.dataDir, this.env.preset);
    this.applyStored();
    await this.loadPlugins();
    let t: NodeJS.Timeout | undefined;
    const ready = this.connect().then(() => {}), extras = this.changes.exclusive(() => this.reconfigure());
    this.inBackground('Starting', extras);
    await Promise.race([Promise.allSettled([ready, extras]), new Promise((r) => { t = setTimeout(r, patience); })]);
    clearTimeout(t);
  }
  /** For the command line: open the storage once and say plainly if that fails. Nothing else starts. */
  async open() {
    this.stored = loadStored(this.env.dataDir, this.env.preset);
    this.applyStored();
    await this.loadPlugins();
    const def = await this.def('store', this.config.storage.adapter);
    this.db.set(await this.openStore(def.id, await this.storeOptions(this.config.storage, def), { init: true, resolved: true }));
  }
  async stop() {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.retry);
    this.events.closeAll();
    const quietly = async (what: string, p: Promise<unknown> | undefined) => { try { await (p && withTimeout(p, 5000, what)); } catch (e) { this.log.warn(`While stopping: ${message(e)}`); } };
    await quietly('Connected apps', this.connections?.stop());
    await quietly('A background task', Promise.allSettled([...this.background]));
    await quietly('The database', this.db.close());
    await quietly('The file store', this.blobs?.then((b) => b.close?.()));
  }
  private applyStored() {
    this.config = overlay(this.stored, this.env);
    this.auth = new Auth(this.env.token ?? this.stored.tokenHash);
  }
  /** Fire and forget, but waited for on shutdown and never an unhandled rejection. */
  inBackground(what: string, p: Promise<unknown>) {
    const q: Promise<unknown> = p.catch((e: unknown) => this.log.warn(`${what}: ${message(e)}`)).finally(() => this.background.delete(q));
    this.background.add(q);
  }

  /* ---------- main store ---------- */
  private async storeOptions(p: Placement, def: StoreDef): Promise<Options> {
    const url = this.env.databaseUrl;
    return resolveOptions(def, url && this.env.locked.get('storage.adapter') === 'PARTWALL_DATABASE_URL' && p.adapter === def.id ? { ...p.options, ...optionsForUrl(def, url) } : p.options);
  }
  async openStore(adapter: string, given: Options, o: { init: boolean; resolved?: boolean } = { init: true }): Promise<Store> {
    const def = await this.def('store', adapter), options = o.resolved ? given : resolveOptions(def, given);
    let store: Store | undefined, abandoned = false;
    const opening = (async () => {
      const s = await def.create(options, this.adapterContext());
      store = s;
      if (abandoned) { await s.close(); return s; }
      if (o.init) await s.init();
      await s.ping();
      return s;
    })();
    try { return await withTimeout(opening, 15_000, def.label); } catch (e) {
      abandoned = true; opening.catch(() => {});
      await store?.close().catch(() => {});
      if (e instanceof AppError && e.code !== 'unavailable') throw e;
      throw new AppError('unavailable', `${def.label} could not be opened: ${redact(message(e), def, options)}`);
    }
  }
  /** Keeps trying with growing pauses, so a database container that starts later is no problem. */
  private async connect(): Promise<void> {
    const mine = ++this.attempt;
    try {
      const def = await this.def('store', this.config.storage.adapter);
      const s = await this.openStore(def.id, await this.storeOptions(this.config.storage, def), { init: true, resolved: true });
      if (this.stopped || mine !== this.attempt) { await s.close(); return; }
      this.db.set(s); this.storeStatus = { state: 'ok', detail: def.label };
      this.service.useStore(this.db);
      this.log.info(`Storage ready: ${def.label}`);
    } catch (e) {
      if (this.stopped || mine !== this.attempt) return;
      const wait = this.retryMs; this.retryMs = Math.min(wait * 2, 30_000);
      this.storeStatus = { state: 'error', detail: message(e) };
      this.db.offline = `Your inventory cannot be reached right now. ${message(e)} Partwall keeps trying.`;
      this.log.warn(`${message(e)} Trying again in ${Math.round(wait / 1000)} s.`);
      this.retry = setTimeout(() => void this.connect(), wait);
      this.retry.unref();
    }
  }
  async storageStatus(): Promise<Status> {
    if (!this.db.get()) return this.storeStatus;
    try { await withTimeout(this.db.ping(), 3000, 'The database'); return this.storeStatus; } catch (e) { return { state: 'error', detail: redact(message(e), undefined, this.config.storage.options) }; }
  }

  /* ---------- photos and models ---------- */
  private wantsFiles() { return this.config.features.photos || this.config.features.models3d; }
  async openFiles(adapter: string, given: Options): Promise<BlobStore> {
    const def = await this.def('files', adapter), options = resolveOptions(def, given);
    let b: BlobStore | undefined;
    try {
      b = await withTimeout(def.create(options, this.adapterContext()), 15_000, def.label);
      await withTimeout(b.ping(), 15_000, def.label);
      return b;
    } catch (e) {
      await b?.close?.().catch(() => {});
      if (e instanceof AppError && e.code !== 'unavailable') throw e;
      throw new AppError('unavailable', `${def.label} could not be opened: ${redact(message(e), def, options)}`);
    }
  }
  /** Opened on first use; a failure is not remembered, so the next request tries again. */
  files(): Promise<BlobStore> {
    if (!this.blobs) {
      const p = this.openFiles(this.config.files.adapter, this.config.files.options);
      this.blobs = p; this.blobStatus = { state: 'connecting' };
      p.then(() => { if (this.blobs === p) this.blobStatus = { state: 'ok' }; }, (e: unknown) => { if (this.blobs === p) { this.blobs = null; this.blobStatus = { state: 'error', detail: message(e) }; } });
    }
    return this.blobs;
  }
  /** Runs something that writes files; waits while files are being moved to another place. */
  withFiles<T>(fn: (b: BlobStore) => Promise<T>): Promise<T> { return this.fileGate.shared(async () => fn(await this.files())); }

  async storeFile(kind: 'images' | 'models', ext: string, data: Uint8Array, partId: string, model?: Omit<ModelRef, 'key'>): Promise<PartView> {
    const key = newKey(kind, ext);
    const r = await this.withFiles(async (b) => {
      await b.put(key, data, typeOf(key));
      try { return await this.service.setFile(partId, model ? { model: { key, ...model } } : { imageKey: key }); } catch (e) { await b.delete(key).catch(() => {}); throw e; }
    });
    await this.removeFiles(r.orphan);
    return r.part;
  }
  /** Deletes files nothing points at any more. A failure leaves an unused file behind, never a broken part. */
  async removeFiles(keys: string[]) {
    if (!keys.length) return;
    try {
      const used = new Set(await this.fileKeys());
      await this.withFiles(async (b) => { for (const k of keys) if (!used.has(k)) await b.delete(k); });
    } catch (e) { this.log.warn(`An unused file could not be deleted: ${message(e)}`); }
  }
  private fileKeys(): Promise<string[]> {
    return this.db.tx(async (t) => [...(await t.listParts()).flatMap((p) => [p.imageKey, p.model?.key]), ...(await t.listProjects()).map((p) => p.imageKey)].filter((k): k is string => !!k), { readonly: true });
  }

  /* ---------- catalog and 3D models ---------- */
  private async modelProviders() {
    if (!this.models) {
      const out: ModelProvider[] = [];
      for (const d of await this.defs('model')) try { out.push(await d.create(resolveOptions(d, {}), this.adapterContext())); } catch (e) { this.log.warn(`3D source ${d.label}: ${message(e)}`); }
      this.models = out;
    }
    return this.models;
  }
  async findModel(id: string, lcscId?: string): Promise<{ part: PartView; found: boolean; message: string }> {
    const part = await this.service.getPart(id);
    const known = lcscId ?? part.catalog?.lcscId ?? (part.catalog && /^C\d+$/i.test(part.catalog.id) ? part.catalog.id : undefined);
    if (!known && !part.package && !part.partNumber) return { part, found: false, message: 'Add the package (for example SOIC-8) or a catalog number first, so there is something to search for.' };
    const { findModel } = await this.load('models');
    const hit = await findModel(await this.modelProviders(), { ...(known && { lcscId: known }), partNumber: part.partNumber, package: part.package, category: part.category });
    if (!hit) return { part, found: false, message: `No 3D model was found for ${part.name}. You can upload one instead.` };
    const data = await withTimeout(hit.fetch(), 30_000, hit.source);
    if (data.length > MAX_MODEL) throw new AppError('invalid', 'The model that was found is too big to keep.');
    checkModel(data, hit.format);
    const { fetch: _f, ...ref } = hit;
    const next = await this.storeFile('models', hit.format, data, id, ref);
    return { part: next, found: true, message: hit.match === 'exact' ? `Found the exact model on ${hit.source}.` : `Found a model of the ${part.package || 'right'} package on ${hit.source}. It has the right shape but is not this exact part.` };
  }
  /** The photo and model are extras: if they cannot be fetched the part is still added. */
  async addFromCatalog(p: CatalogPart, extra: Partial<PartInput>, who: Who, o: { withModel?: boolean; wait?: boolean } = {}): Promise<PartView> {
    const own = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined)) as Partial<PartInput>;
    let part = await this.service.createPart({
      name: p.name || p.partNumber || p.id, category: p.category, partNumber: p.partNumber, manufacturer: p.manufacturer, description: p.description, package: p.package,
      specs: p.specs.slice(0, 8), datasheetUrl: /^https?:\/\//i.test(p.datasheetUrl) ? p.datasheetUrl : '',
      catalog: { provider: p.provider, id: p.id, ...(p.url && { url: p.url }), ...(p.lcscId && { lcscId: p.lcscId }) }, ...own,
    }, who);
    const extras = async () => {
      if (p.imageUrl && this.config.features.photos) try { part = await this.saveImageFrom(part.id, p.imageUrl); } catch (e) { this.log.warn(`No picture for ${part.name}: ${message(e)}`); }
      if (o.withModel && this.config.features.models3d) try { part = (await this.findModel(part.id, p.lcscId)).part; } catch (e) { this.log.warn(`No 3D model for ${part.name}: ${message(e)}`); }
    };
    if (o.wait) await extras(); else this.inBackground('Catalog extras', extras());
    return this.service.getPart(part.id).then(({ usedIn: _u, recent: _r, ...v }) => v);
  }
  async saveImageFrom(partId: string, url: string, o: { allowPrivate?: boolean } = {}) {
    const { data, ext } = await fetchImage(url, o);
    return this.storeFile('images', ext, data, partId);
  }

  /* ---------- applying settings ---------- */
  /** Brings what is running in line with the config, touching only what changed. Optional parts never throw. */
  async reconfigure() {
    const { features: f, files, catalogs, connections, name } = this.config;
    if (!f.live) this.events.closeAll();
    if (!f.models3d) this.models = null;

    const filesKey = JSON.stringify([this.wantsFiles(), files]);
    if (filesKey !== this.active.files) {
      const old = this.blobs; this.blobs = null; this.active.files = filesKey;
      if (old) this.inBackground('Closing the file store', old.then((b) => b.close?.(), () => {}));
      if (this.wantsFiles()) await withTimeout(this.files(), 5000, 'The file store').catch((e: unknown) => this.log.warn(message(e)));
      else this.blobStatus = { state: 'ok', detail: 'Not in use' };
    }

    const wanted = f.lookup ? Object.entries(catalogs).filter(([id, c]) => c.enabled && id !== 'library') : [];
    const lookupKey = f.lookup ? JSON.stringify([f.library, wanted]) : '';
    if (lookupKey !== this.active.lookup) { this.active.lookup = lookupKey; this.lookup = null; if (f.lookup) await this.startLookup(wanted); }

    const managerKey = f.connections ? JSON.stringify([name, this.publicUrl()]) : '';
    if (managerKey !== this.active.manager) {
      const old = this.connections; this.connections = null; this.active.manager = managerKey; this.active.connections = '';
      if (old) await withTimeout(old.stop(), 10_000, 'Connected apps').catch((e: unknown) => this.log.warn(message(e)));
      if (managerKey) try { const { ConnectionManager } = await this.load('integrations'); this.connections = new ConnectionManager(await this.defs('connection'), this.connectionContext()); } catch (e) { this.active.manager = ''; this.log.warn(`Connected apps could not start: ${message(e)}`); }
    }
    const listKey = JSON.stringify(connections);
    if (this.connections && listKey !== this.active.connections) {
      this.active.connections = listKey;
      const list = [];
      for (const c of connections) { const d = (await this.defs('connection')).find((x) => x.id === c.adapter); try { list.push(d ? { ...c, options: resolveOptions(d, c.options) } : c); } catch (e) { this.log.warn(`${c.label} is off: ${message(e)}`); list.push({ ...c, enabled: false }); } }
      await withTimeout(this.connections.apply(list), 10_000, 'A connected app').catch((e: unknown) => this.log.warn(message(e)));
    }
  }
  private async startLookup(wanted: [string, { options: Options }][]) {
    try {
      const { Lookup } = await this.load('catalog'), defs = await this.defs('catalog');
      const providers: { def: CatalogDef; provider: CatalogProvider }[] = [];
      for (const [id, options] of [...(this.config.features.library ? [['library', this.config.catalogs['library']?.options ?? {}] as const] : []), ...wanted.map(([id, c]) => [id, c.options] as const)]) {
        const def = defs.find((d) => d.id === id);
        if (!def) { this.log.warn(`Catalog "${id}" is not known.`); continue; }
        try { providers.push({ def, provider: await withTimeout(def.create(resolveOptions(def, options), this.adapterContext()), 15_000, def.label) }); } catch (e) { this.log.warn(`${def.label} is not available: ${redact(message(e), def, options)}`); }
      }
      this.lookup = new Lookup(providers);
    } catch (e) { this.active.lookup = ''; this.log.warn(`Part lookup could not start: ${message(e)}`); }
  }
  feature(id: FeatureId) { if (!this.config.features[id]) throw new AppError('feature_off', FEATURE_OFF[id]); }
  /** Refuses a change to something the environment fixes, unless it is not really a change. */
  private lockCheck(path: string, changed: boolean) {
    const by = this.env.locked.get(path);
    if (by && changed) throw new AppError('conflict', `This is fixed by ${by}. Change it there and restart Partwall.`, { path });
    return !by;
  }

  update(p: SetupPatch): Promise<void> {
    return this.changes.exclusive(async () => {
      const next = structuredClone(this.stored), now = this.config;
      if (p.name !== undefined && this.lockCheck('name', p.name !== now.name)) next.name = p.name;
      for (const id of FEATURE_IDS) { const v = p.features?.[id]; if (v !== undefined && this.lockCheck(`features.${id}`, v !== now.features[id])) next.features[id] = v; }
      const f = { ...next.features, ...this.env.features };

      for (const [id, c] of Object.entries(p.catalogs ?? {})) {
        const old = now.catalogs[id], path = `catalogs.${id}`;
        const enabled = this.lockCheck(`${path}.enabled`, c.enabled !== old?.enabled) ? c.enabled : next.catalogs[id]?.enabled ?? c.enabled;
        const options = c.options ? unmaskOptions(c.options, old?.options) : { ...next.catalogs[id]?.options };
        for (const [k, v] of Object.entries(options)) if (!this.lockCheck(`${path}.options.${k}`, v !== old?.options[k])) delete options[k];
        if (f.lookup) { const d = await this.def('catalog', id); if (enabled) resolveOptions(d, { ...options, ...this.env.catalogs[id]?.options }); }
        next.catalogs[id] = { enabled, options };
      }
      if (p.connections) {
        const ids = new Set<string>();
        next.connections = [];
        for (const c of p.connections) {
          const id = c.id || randomUUID(), old = this.stored.connections.find((x) => x.id === id);
          if (ids.has(id)) throw new AppError('invalid', 'Two connections have the same id.');
          ids.add(id);
          const options = unmaskOptions(c.options ?? {}, old?.adapter === c.adapter ? old.options : undefined, f.connections ? await this.def('connection', c.adapter) : undefined), enabled = c.enabled ?? true;
          const unchanged = old && old.adapter === c.adapter && old.enabled === enabled && JSON.stringify(old.options) === JSON.stringify(options);
          let label = c.label?.trim() || old?.label || c.adapter;
          if (f.connections && !unchanged) { const d = await this.def('connection', c.adapter); if (enabled) resolveOptions(d, options); if (!c.label?.trim() && !old) label = d.label; }
          next.connections.push({ id, adapter: c.adapter, label, enabled, options });
        }
      }
      if (p.token !== undefined && p.token !== SET && this.lockCheck('token', true)) {
        if (p.token) next.tokenHash = await hashToken(p.token); else delete next.tokenHash;
      }
      if (p.setupDone !== undefined) next.setupDone = p.setupDone;
      await this.save(next);
    });
  }
  private async save(next: StoredConfig) {
    try { saveStored(this.env.dataDir, next); } catch (e) { throw new AppError('unavailable', `The settings could not be saved in ${this.env.dataDir}: ${message(e)}`); }
    this.stored = next; this.applyStored();
    await this.reconfigure();
  }
  private placeLocked(path: 'storage' | 'files') {
    for (const [k, by] of this.env.locked) if (k.startsWith(`${path}.`)) throw new AppError('conflict', `This is fixed by ${by}. Change it there and restart Partwall.`, { path });
  }

  /* ---------- moving to another place ---------- */
  /** Test, copy, compare, save, swap. Until the swap everything still runs on the old store, which is never changed. */
  async switchStorage(o: { adapter: string; options: Options; copy: boolean; overwrite?: boolean }): Promise<{ parts: number; projects: number } | null> {
    this.placeLocked('storage');
    return this.changes.exclusive(async () => {
      const def = await this.def('store', o.adapter), cur = this.config.storage;
      const options = resolveOptions(def, unmaskOptions(o.options, cur.adapter === o.adapter ? cur.options : undefined, def));
      if (cur.adapter === o.adapter && JSON.stringify(resolveOptions(def, cur.options)) === JSON.stringify(options)) throw new AppError('conflict', 'Your inventory is already stored there.');
      const from = this.db.get();
      if (o.copy && !from) throw new AppError('unavailable', `There is nothing to copy from: ${this.db.offline}`);
      const to = await this.openStore(def.id, options, { init: true, resolved: true });
      try {
        return await this.db.writes.exclusive(async () => {
          let copied: { parts: number; projects: number } | null = null;
          if (o.copy && from) {
            const { copyStore } = await this.load('storage');
            await copyStore(from, to, { overwrite: o.overwrite ?? false });
            const [a, b] = [await counts(from), await counts(to)];
            if (JSON.stringify(a) !== JSON.stringify(b)) throw new AppError('unavailable', 'The copy does not match the original, so nothing was switched. Your inventory is still where it was.', { original: a, copy: b });
            copied = { parts: b.parts, projects: b.projects };
          }
          const next = { ...this.stored, storage: { adapter: def.id, options } };
          try { saveStored(this.env.dataDir, next); } catch (e) { throw new AppError('unavailable', `The settings could not be saved, so nothing was switched: ${message(e)}`); }
          this.attempt++; clearTimeout(this.retry);
          this.stored = next; this.applyStored();
          this.db.set(to); this.storeStatus = { state: 'ok', detail: def.label };
          if (from) this.inBackground('Closing the old store', this.db.retire(from));
          this.log.info(`Storage is now ${def.label}`);
          this.service.useStore(this.db);
          return copied;
        });
      } catch (e) { if (this.db.get() !== to) await to.close().catch(() => {}); throw e; }
    });
  }
  async switchFiles(o: { adapter: string; options: Options; copy: boolean }): Promise<number> {
    this.placeLocked('files');
    return this.changes.exclusive(async () => {
      const cur = this.config.files, def = await this.def('files', o.adapter);
      const options = resolveOptions(def, unmaskOptions(o.options, cur.adapter === o.adapter ? cur.options : undefined, def));
      if (cur.adapter === o.adapter && JSON.stringify(resolveOptions(def, cur.options)) === JSON.stringify(options)) throw new AppError('conflict', 'Your files are already stored there.');
      const to = await this.openFiles(def.id, options);
      let kept = false;
      try {
        return await this.fileGate.exclusive(async () => {
          let n = 0;
          if (o.copy) {
            const from = await this.files(), keys = [...new Set(await this.fileKeys())];
            // A file that is already missing here must not block the move
            const { missing } = await (await this.load('blobs')).copyBlobs(from, to, keys);
            if (missing.length) this.log.warn(`${missing.length} files were already missing and could not be copied: ${missing.slice(0, 5).join(', ')}`);
            const there = keys.filter((k) => !missing.includes(k));
            for (const k of there) if (!(await to.get(k))) throw new AppError('unavailable', 'Not every file arrived, so nothing was switched. Your files are still where they were.');
            n = there.length;
          }
          const next = { ...this.stored, files: { adapter: def.id, options } };
          try { saveStored(this.env.dataDir, next); } catch (e) { throw new AppError('unavailable', `The settings could not be saved, so nothing was switched: ${message(e)}`); }
          const old = this.blobs;
          this.stored = next; this.applyStored();
          this.active.files = JSON.stringify([this.wantsFiles(), this.config.files]);
          this.blobs = Promise.resolve(to); this.blobStatus = { state: 'ok' }; kept = true;
          if (old) this.inBackground('Closing the old file store', old.then((b) => b.close?.(), () => {}));
          return n;
        });
      } finally { if (!kept) await to.close?.().catch(() => {}); }
    });
  }

  async status() {
    const conns: Record<string, Status> = {};
    const live = this.connections?.status() ?? {};
    for (const c of this.config.connections) if (c.enabled && live[c.id]) conns[c.id] = live[c.id]!;
    if (this.wantsFiles() && !this.blobs) await withTimeout(this.files(), 3000, 'The file store').catch(() => {});
    return { storage: await this.storageStatus(), files: this.blobStatus, connections: conns };
  }
}

async function counts(s: Store) {
  return s.tx(async (t) => ({ parts: (await t.listParts()).length, projects: (await t.listProjects()).length, allocations: (await t.listAllocations()).length, movements: (await t.listMovements({ limit: 1_000_000 })).length }), { readonly: true });
}
const FEATURE_OFF: Record<FeatureId, string> = {
  mcp: 'Agent access is switched off. Turn it on in settings.', live: 'Live updates are switched off. Turn them on in settings.',
  photos: 'Photos are switched off. Turn them on in settings.', lookup: 'Part lookup is switched off. Turn it on in settings.',
  library: 'The offline library is switched off. Turn it on in settings.', models3d: '3D models are switched off. Turn them on in settings.',
  connections: 'Connected apps are switched off. Turn them on in settings.', metrics: 'Metrics are switched off. Turn them on in settings.',
  motion: 'Motion is switched off. Turn it on in settings.',
};
