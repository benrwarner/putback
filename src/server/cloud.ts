/*
 * Cloud mode: the inventory lives in putback cloud and this server is its door at home.
 *
 * Changes are sent to the cloud, never made here. A full copy is kept in its own database and refreshed whenever the
 * cloud says something changed, so the wall, connected apps and backups read it exactly as they read a local
 * inventory, and keep working (read-only) without internet. The inventory that was here before is never touched.
 */
import { createHash } from 'node:crypto';
import type { BlobStore, Logger, Store } from '../core/adapters.js';
import { writeSnapshot } from '../core/service.js';
import { AppError, type AppEvent, type Snapshot } from '../core/types.js';
import { BIG } from './schemas.js';
import { readCapped, typeOf } from './files.js';
import { message } from './log.js';

export const OFFLINE = 'putback cloud cannot be reached, so this shows the last copy and nothing can be changed. Try again when the internet is back.';
const REFUSED = 'putback cloud refused the access token. Connect again in setup with a new one.';
const PING = 30_000;
const PASS = ['content-type', 'accept', 'mcp-session-id', 'mcp-protocol-version', 'x-putback-actor'];

/** The id of the movement an answer reports, when it is a stock move. */
function movementIn(body: ArrayBuffer): string | undefined {
  try { const id = (JSON.parse(new TextDecoder().decode(body)) as { movement?: { id?: unknown } } | null)?.movement?.id; return typeof id === 'string' ? id : undefined; } catch { return undefined; }
}

export interface CloudOptions { url: string; token: string; mirror: Store; files: BlobStore; log: Logger; announce(e: AppEvent): void }

/** An address the token may be sent to: encrypted, or on the home network for trying things out. */
export function cloudAddress(input: string, home: (host: string) => boolean): string {
  let u: URL;
  try { u = new URL(input.trim()); } catch { throw new AppError('invalid', 'Type the cloud address, starting with https://.'); }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && home(u.host))) throw new AppError('invalid', 'The cloud address must start with https://.');
  return u.origin;
}

export class CloudLink {
  online = false;
  private ws: WebSocket | null = null;
  private retry: NodeJS.Timeout | undefined;
  private beat: NodeJS.Timeout | undefined;
  private wait = 1000;
  private stopped = false;
  private running: Promise<void> | null = null;
  private queued: Promise<void> | null = null;
  /** The movements the copy holds, and a fingerprint of the whole of it. */
  private have = new Set<string>();
  private copy = '';
  private told: Promise<void> = Promise.resolve();

  constructor(private o: CloudOptions) {}
  get url() { return this.o.url; }

  /* ---------- talking to the cloud ---------- */
  private async request(path: string, init: { method?: string; headers?: Record<string, string>; body?: Uint8Array<ArrayBuffer> } = {}) {
    let r: Response;
    try {
      r = await fetch(this.o.url + path, { ...init, headers: { ...init.headers, authorization: `Bearer ${this.o.token}` }, redirect: 'error', signal: AbortSignal.timeout(60_000) });
    } catch { throw new AppError('unavailable', OFFLINE); }
    if (r.status === 401) throw new AppError('unavailable', REFUSED);
    return r;
  }

  /** Sends a change on and brings the copy up to date before answering, so whoever asks next sees it. */
  async forward(req: Request): Promise<Response> {
    const u = new URL(req.url);
    const headers = Object.fromEntries(PASS.flatMap((h) => { const v = req.headers.get(h); return v === null ? [] : [[h, v]]; }));
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : (await readCapped(req, BIG)) as Uint8Array<ArrayBuffer>;
    const r = await this.request(u.pathname + u.search, { method: req.method, headers, ...(body?.length && { body }) });
    const out = await r.arrayBuffer();
    // An agent's listing or greeting changes nothing; only a tool call can
    const changes = req.method !== 'GET' && (u.pathname !== '/mcp' || new TextDecoder().decode(body).includes('"tools/call"'));
    if (r.ok && changes) await this.catchUp(movementIn(out)).catch((e: unknown) => this.o.log.warn(`The copy could not be refreshed: ${message(e)}`));
    const keep = ['content-type', 'mcp-session-id', 'allow'].flatMap((h) => { const v = r.headers.get(h); return v === null ? [] : [[h, v] as [string, string]]; });
    return new Response(r.status === 204 ? null : out, { status: r.status, headers: keep });
  }

  /** Copies the whole inventory down. Calls that arrive while one is running share the next one. */
  sync(): Promise<void> {
    if (this.running) return (this.queued ??= this.running.catch(() => {}).then(() => { this.queued = null; return this.sync(); }));
    return (this.running = this.pull().finally(() => { this.running = null; }));
  }
  /** Brings the copy up to date. A movement it already holds came down with an earlier copy, so nothing is fetched. */
  private async catchUp(movementId?: string) {
    if (movementId) {
      await this.running?.catch(() => {});
      if (this.have.has(movementId)) return;
    }
    await this.sync();
  }
  private async pull() {
    const r = await this.request('/api/v1/export.json');
    if (!r.ok) throw new AppError('unavailable', `putback cloud answered ${r.status}.`);
    const s = (await r.json()) as Snapshot;
    if (s?.format !== 'putback' || s.version !== 1) throw new AppError('unavailable', 'That address did not answer like putback cloud.');
    if (this.stopped) return;
    const copy = createHash('sha256').update(JSON.stringify({ ...s, exportedAt: '' })).digest('hex');
    if (copy === this.copy) return;
    await writeSnapshot(this.o.mirror, s);
    this.copy = copy;
    this.have = new Set(s.movements.map((m) => m.id));
  }

  /** Photos and models are fetched the first time they are looked at, then kept. */
  readonly files: BlobStore = {
    get: async (key) => {
      const have = await this.o.files.get(key);
      if (have) return have;
      const r = await this.request(`/api/v1/files/${key}`);
      if (!r.ok) return null;
      const data = new Uint8Array(await r.arrayBuffer());
      await this.o.files.put(key, data, typeOf(key));
      return { data, contentType: typeOf(key) };
    },
    put: async () => { throw new AppError('conflict', 'Files are added through putback cloud.'); },
    delete: async () => {},
    ping: async () => {},
  };

  /* ---------- hearing about changes ---------- */
  start() { this.listen(); }
  private listen() {
    if (this.stopped) return;
    // Node's WebSocket takes headers as a second argument, which the standard type does not know about
    const Socket = WebSocket as unknown as new (url: string, o: { headers: Record<string, string> }) => WebSocket;
    const ws = (this.ws = new Socket(`${this.o.url.replace(/^http/, 'ws')}/api/v1/live`, { headers: { authorization: `Bearer ${this.o.token}` } }));
    let heard = Date.now(), done = false;
    const lost = (code?: number) => {
      if (done) return;
      done = true;
      clearInterval(this.beat);
      if (this.stopped) return;
      // The cloud asks for a fresh connection now and then; that is not an outage
      if (code === 4000) return this.listen();
      if (this.online) { this.online = false; this.o.announce({ type: 'reset' }); }
      this.retry = setTimeout(() => this.listen(), this.wait);
      this.retry.unref();
      this.wait = Math.min(this.wait * 2, 30_000);
    };
    ws.onopen = () => {
      this.wait = 1000;
      this.beat = setInterval(() => { if (Date.now() - heard > PING * 2.5) { ws.close(); lost(); } else ws.send('ping'); }, PING);
      this.beat.unref();
      // Catch up on whatever happened while nobody was listening
      this.sync().then(() => { this.online = true; this.o.announce({ type: 'reset' }); }, (e: unknown) => { this.o.log.warn(message(e)); ws.close(); lost(); });
    };
    ws.onmessage = (m) => {
      heard = Date.now();
      const text = String(m.data);
      if (text === 'pong') return;
      // Fetch at once, so a burst shares one copy, but pass events on in the order they came
      const ready = new Promise<AppEvent>((ok) => ok(JSON.parse(text) as AppEvent))
        .then(async (e) => { await this.catchUp(e.type === 'movement' ? e.movement.id : undefined); return e; })
        .catch((e: unknown) => { this.o.log.warn(`The copy could not be refreshed: ${message(e)}`); });
      this.told = this.told.then(() => ready).then((e) => { if (e) this.o.announce(e); }).catch((e: unknown) => this.o.log.warn(message(e)));
    };
    ws.onclose = (e) => lost(e.code);
    ws.onerror = () => {};
  }
  async stop() {
    this.stopped = true;
    clearTimeout(this.retry);
    clearInterval(this.beat);
    this.ws?.close();
    await this.running?.catch(() => {});
  }
}

/** What the rest of the server sees: the copy, which only the link may write. */
export const lookOnly = (s: Store): Store => ({
  init: () => s.init(), ping: () => s.ping(), close: () => s.close(),
  tx: (fn, o) => (o?.readonly ? s.tx(fn, o) : Promise.reject(new AppError('conflict', 'This inventory is in putback cloud. Change it on the wall or through your agent.'))),
});
