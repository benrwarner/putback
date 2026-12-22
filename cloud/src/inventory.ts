/** One customer's inventory: the self-hosted rules, API and agent tools, running against this object's own database. */
import { DurableObject } from 'cloudflare:workers';
import { Hono } from 'hono';
import { onEasyedaSite } from '../../src/catalog/easyeda';
import { createLcsc } from '../../src/catalog/lcsc';
import { Lookup } from '../../src/catalog/lookup';
import type { BlobStore, CatalogDef, Logger, ModelProvider } from '../../src/core/adapters';
import { PRESETS, type FeatureId, type Features } from '../../src/core/features';
import { InventoryService } from '../../src/core/service';
import { AppError } from '../../src/core/types';
import { mcpHandler } from '../../src/mcp/http';
import { MODEL_PROVIDERS } from '../../src/models/index';
import type { AppEnv } from '../../src/server/app';
import { resolveOptions } from '../../src/server/config';
import { MAX_IMAGE, MAX_MODEL, checkImage, checkModel, modelFormat, readUpload, typeOf, validKey } from '../../src/server/files';
import { PartMedia } from '../../src/server/media';
import { fileRoutes } from '../../src/server/routes/files';
import { inventoryRoutes } from '../../src/server/routes/inventory';
import { lookupRoutes } from '../../src/server/routes/lookup';
import type { Runtime } from '../../src/server/runtime';
import { BIG, checkSnapshot, readJson, snapshot } from '../../src/server/schemas';
import { ACCOUNT, ENTITLED, type Env } from './env';
import { r2Files } from './files';
import { durableStore, mustBeWritable, readOnly } from './store';

/* Connected apps and metrics belong to the putback at home; the offline library has no place to live here. */
const FEATURES: Features = { ...PRESETS.full.features, library: false, connections: false, metrics: false };
const NAME = 'putback';
const STATUS = { invalid: 400, unauthorized: 401, feature_off: 403, not_found: 404, conflict: 409, not_enough: 409, unavailable: 503 } as const;
const DAY = 86_400_000;
/** An open wall reconnects after this, which checks its token again. */
const SOCKET_AGE = 3_600_000;
const log: Logger = { info: (m, x) => console.log(m, x ?? ''), warn: (m, x) => console.warn(m, x ?? ''), error: (m, x) => console.error(m, x ?? '') };

const lcsc: CatalogDef = { id: 'lcsc', label: 'LCSC and JLCPCB', description: '', runs: 'cloud', options: [], matches: (id) => /^C\d{2,10}$/i.test(id.trim()), create: async (o) => createLcsc({ ...o, easyeda: false }) };

class CloudParts extends PartMedia {
  readonly log = log;
  readonly lookup: Lookup;
  private models: Promise<ModelProvider[]> | null = null;
  // A Worker has no home network to protect, and no DNS lookup to protect it with
  protected override allowPrivatePictures = true;
  constructor(readonly service: InventoryService, private blobs: BlobStore, private keep: (p: Promise<unknown>) => void, private easyeda: boolean) {
    super();
    this.lookup = new Lookup([{ def: lcsc, provider: createLcsc({ easyeda }) }]);
  }
  /** Also covers an address sent in by a putback at home, which does its own lookups. */
  override async saveImageFrom(partId: string, url: string) {
    if (!this.easyeda && onEasyedaSite(url)) throw new AppError('feature_off', 'putback cloud does not fetch pictures from EasyEDA or LCSC. Upload your own picture instead.');
    return super.saveImageFrom(partId, url);
  }
  features() { return FEATURES; }
  async uses(key: string) { return (await this.fileKeys()).includes(key); }
  feature(id: FeatureId) { if (!FEATURES[id]) throw new AppError('feature_off', 'putback cloud does not do this. It stays with the putback at home.'); }
  async files() { return this.blobs; }
  withFiles<T>(fn: (b: BlobStore) => Promise<T>) { return fn(this.blobs); }
  inBackground(what: string, p: Promise<unknown>) { this.keep(p.catch((e: unknown) => log.warn(`${what}: ${e instanceof Error ? e.message : e}`))); }
  protected modelProviders() {
    return (this.models ??= Promise.all(MODEL_PROVIDERS.filter((d) => this.easyeda || d.id !== 'easyeda').map((d) => d.create(resolveOptions(d, {}), { dataDir: '', log }))));
  }
}

export class Inventory extends DurableObject<Env> {
  private app: Hono<AppEnv> | null = null;
  private service!: InventoryService;
  private account = '';

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answered without waking the object, so an idle wall costs nothing
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    void ctx.blockConcurrencyWhile(() => this.open());
  }

  private async open() {
    this.account = (await this.ctx.storage.get<string>('account')) ?? '';
    const store = durableStore(this.ctx.storage);
    await store.init();
    this.service = new InventoryService(store);
    this.app = this.build(r2Files(this.env.FILES, this.ctx.storage.sql, () => this.account, Number(this.env.FILE_LIMIT_MB) || 1024));
    this.service.on((e) => { this.broadcast(JSON.stringify(e)); this.ctx.waitUntil(this.scheduleBackup()); });
  }

  /** Everything this account keeps here: open walls, the database, the pending copy, and its files in R2. */
  async purge(account: string) {
    await this.ctx.blockConcurrencyWhile(async () => {
      for (const ws of this.ctx.getWebSockets()) try { ws.close(4001, 'Account deleted'); } catch { /* already gone */ }
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      // Its tables are gone, so the next request, if one ever comes, starts over
      this.app = null;
      this.account = '';
      let cursor: string | undefined;
      do {
        const found = await this.env.FILES.list({ prefix: `accounts/${account}/`, cursor });
        if (found.objects.length) await this.env.FILES.delete(found.objects.map((o) => o.key));
        cursor = found.truncated ? found.cursor : undefined;
      } while (cursor);
    });
  }

  override async fetch(req: Request): Promise<Response> {
    if (!this.app) await this.ctx.blockConcurrencyWhile(async () => { if (!this.app) await this.open(); });
    const account = req.headers.get(ACCOUNT)!;
    if (this.account !== account) await this.ctx.storage.put('account', (this.account = account));
    return readOnly.run(req.headers.get(ENTITLED) !== '1', async () => this.app!.fetch(req));
  }

  private build(blobs: BlobStore) {
    const service = this.service;
    const parts = new CloudParts(service, blobs, (p) => this.ctx.waitUntil(p), this.env.EASYEDA === 'on');
    const mcp = mcpHandler({ service, features: () => FEATURES, lookup: () => parts.lookup, addFromCatalog: (p, extra, who) => parts.addFromCatalog(p, extra, who, { withModel: true }), publicUrl: () => '', appName: () => NAME });

    const app = new Hono<AppEnv>();
    app.onError((e, c) => {
      if (e instanceof AppError) return c.json({ error: { code: e.code, message: e.message, ...(e.details !== undefined && { details: e.details }) } }, STATUS[e.code]);
      log.error(`${c.req.method} ${c.req.path} failed`, e);
      return c.json({ error: { code: 'internal', message: 'Something went wrong in putback cloud.' } }, 500);
    });
    app.all('/mcp', (c) => mcp(c.req.raw, c.req.header('x-putback-actor')));

    const api = new Hono<AppEnv>();
    api.use('*', async (c, next) => {
      const actor = c.req.header('x-putback-actor')?.replace(/\p{C}/gu, '').trim().slice(0, 60);
      c.set('who', { actor: actor || 'You' });
      await next();
      if (c.res.status !== 101 && !c.req.path.startsWith('/api/v1/files/')) c.res.headers.set('Cache-Control', 'no-store');
    });
    api.get('/app', (c) => c.json({ name: NAME, hosted: true, setupDone: true, authRequired: true, authed: true, features: FEATURES, writable: c.req.header(ENTITLED) === '1' }));
    api.get('/live', (c) => {
      if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') throw new AppError('invalid', 'Open this address as a WebSocket.');
      if (this.ctx.getWebSockets().length >= 20) throw new AppError('unavailable', 'Too many walls are connected to this account.');
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ since: Date.now() });
      return new Response(null, { status: 101, webSocket: client });
    });
    inventoryRoutes(api, parts);
    fileRoutes(api, parts);
    // Moving an inventory here: the restore brings the file names, then each file is sent under its own name
    api.put('/files/:key{.+}', async (c) => {
      mustBeWritable();
      const key = c.req.param('key');
      if (!validKey(key) || !(await parts.uses(key))) throw new AppError('not_found', 'Nothing in this inventory uses a file of that name. Restore the inventory first.');
      const { data, type } = await readUpload(c.req.raw, key.startsWith('models/') ? MAX_MODEL : MAX_IMAGE);
      if (key.startsWith('models/')) checkModel(data, modelFormat(key.slice(key.lastIndexOf('.') + 1))!);
      else if (typeOf(key) !== typeOf(`x.${checkImage(data, type)}`)) throw new AppError('invalid', 'That file does not match its name.');
      await blobs.put(key, data, typeOf(key));
      return c.body(null, 204);
    });
    lookupRoutes(api, parts as unknown as Runtime);
    api.get('/export.json', async (c) => c.json(await service.exportAll(), 200, { 'Content-Disposition': `attachment; filename="putback-${new Date().toISOString().slice(0, 10)}.json"` }));
    api.post('/restore', async (c) => {
      mustBeWritable();
      const s = checkSnapshot(await readJson(c.req.raw, snapshot, BIG / 4));
      await service.restore(s);
      return c.json({ parts: s.parts.length, projects: s.projects.length });
    });
    api.all('*', (c) => c.json({ error: { code: 'not_found', message: `There is no ${c.req.method} ${c.req.path}.` } }, 404));
    app.route('/api/v1', api);
    return app;
  }

  private broadcast(message: string) {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        if (Date.now() - (ws.deserializeAttachment() as { since: number }).since > SOCKET_AGE) ws.close(4000, 'Connect again');
        else ws.send(message);
      } catch { /* already gone */ }
    }
  }
  override async webSocketMessage() {}
  override async webSocketClose(ws: WebSocket, code: number) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { /* already closed */ } }

  /** A day after the first change since the last copy. An inventory nobody touches is never woken. */
  private async scheduleBackup() {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + DAY);
  }
  /** One file per day of the month, so the last month is kept and nothing needs deleting. */
  override async alarm() {
    if (!this.account) return;
    const day = String(new Date().getUTCDate()).padStart(2, '0');
    await this.env.FILES.put(`accounts/${this.account}/backups/day-${day}.json`, JSON.stringify(await this.service.exportAll()), { httpMetadata: { contentType: 'application/json' } });
  }
}
