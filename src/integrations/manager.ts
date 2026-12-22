import type { Connection, ConnectionContext, ConnectionDef, Options } from '../core/adapters.js';
import { AppError, type AppEvent } from '../core/types.js';

export interface ConnectionConfig { id: string; adapter: string; label: string; enabled: boolean; options: Options }
export type ConnectionStatus = ReturnType<Connection['status']>;

const START_LIMIT_MS = 10_000;
const STOP_LIMIT_MS = 5_000;
const HANDLE_LIMIT_MS = 30_000;
const INBOX = 200;

interface Live { key: string; label: string; conn: Connection | null; ready: boolean; stopped: boolean; problem: string; inbox: AppEvent[]; busy: boolean }

/** Runs the connected apps. Nothing a connection does, including hanging or throwing, reaches the inventory. */
export class ConnectionManager {
  private live = new Map<string, Live>();
  private queue: Promise<void> = Promise.resolve();
  private unsubscribe: (() => void) | null = null;

  /** `defs` is read each time, so plugins may be added to the array later. */
  constructor(private defs: ConnectionDef[], private ctx: ConnectionContext) {}

  /** Starts, restarts and stops only what differs from what is running. Never rejects: problems show in status(). */
  apply(list: ConnectionConfig[]): Promise<void> {
    this.queue = this.queue.then(async () => {
      const wanted = new Map(list.filter((c) => c.enabled).map((c) => [c.id, c]));
      await Promise.all([...this.live].map(([id, l]) => {
        const c = wanted.get(id);
        if (c && keyOf(c) === l.key) { l.label = c.label; wanted.delete(id); return; }
        return this.end(id, l);
      }));
      if (wanted.size) this.unsubscribe ??= this.ctx.service.on((e) => this.fan(e));
      await Promise.all([...wanted.values()].map((c) => this.begin(c)));
      if (!this.live.size) { this.unsubscribe?.(); this.unsubscribe = null; }
    });
    return this.queue;
  }

  /** Only connections that are switched on. */
  status(): Record<string, ConnectionStatus> {
    return Object.fromEntries([...this.live].map(([id, l]) => {
      if (l.problem) return [id, { state: 'error', detail: l.problem }];
      if (!l.ready || !l.conn) return [id, { state: 'connecting' }];
      try { return [id, l.conn.status()]; } catch (e) { return [id, { state: 'error', detail: text(e) }]; }
    }));
  }

  async test(id: string): Promise<string> {
    const l = this.live.get(id);
    if (!l) throw new AppError('not_found', 'That connection is switched off. Switch it on first.');
    if (!l.conn) throw new AppError('unavailable', l.problem || `${l.label} is still starting. Try again in a moment.`);
    return within(l.conn.test(), HANDLE_LIMIT_MS, `${l.label} did not finish the test in time.`);
  }

  stop(): Promise<void> { return this.apply([]); }

  private async begin(c: ConnectionConfig) {
    const l: Live = { key: keyOf(c), label: c.label || c.adapter, conn: null, ready: false, stopped: false, problem: '', inbox: [], busy: false };
    this.live.set(c.id, l);
    const run = async () => {
      const def = this.defs.find((d) => d.id === c.adapter);
      if (!def) throw new AppError('invalid', `There is no connection type called "${c.adapter}". If it is a plugin, check that its file is in the plugins folder.`);
      const conn = await def.create(c.options, this.ctx);
      if (l.stopped) return this.close(l, conn);
      l.conn = conn;
      await conn.start();
      // Switched off while it was still starting: undo whatever start() opened after that.
      if (l.stopped) return this.close(l, conn);
      l.ready = true;
      l.problem = '';
    };
    const started = run().catch(async (e) => {
      l.problem = text(e);
      this.ctx.log.warn(`${l.label} did not start: ${l.problem}`);
      const half = l.conn;
      l.conn = null;
      if (half) await this.close(l, half);
    });
    await within(started, START_LIMIT_MS).catch(() => this.ctx.log.warn(`${l.label} is slow to start; carrying on without waiting`));
  }

  private async end(id: string, l: Live) {
    this.live.delete(id);
    l.stopped = true;
    l.inbox = [];
    if (l.conn) await this.close(l, l.conn);
  }

  private async close(l: Live, conn: Connection) {
    try { await within(conn.stop(), STOP_LIMIT_MS, 'took too long'); } catch (e) { this.ctx.log.warn(`${l.label} did not stop cleanly: ${text(e)}`); }
  }

  private fan(e: AppEvent) {
    for (const l of this.live.values()) {
      if (!l.ready) continue;
      l.inbox.push(e);
      if (l.inbox.length > INBOX) l.inbox.shift();
      if (!l.busy) void this.drain(l);
    }
  }

  /** In order, one at a time per connection, so a slow plugin only delays itself. */
  private async drain(l: Live) {
    l.busy = true;
    for (let e = l.inbox.shift(); e && !l.stopped; e = l.inbox.shift()) {
      try { await within(l.conn!.handle(e), HANDLE_LIMIT_MS, 'took too long with a change'); } catch (err) { this.ctx.log.warn(`${l.label}: ${text(err)}`); }
    }
    l.busy = false;
  }
}

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
const keyOf = (c: ConnectionConfig) => JSON.stringify([c.adapter, Object.entries(c.options ?? {}).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))]);

function within<T>(p: Promise<T>, ms: number, message = 'timed out'): Promise<T> {
  let timer: NodeJS.Timeout;
  return Promise.race([p, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new AppError('unavailable', message)), ms); })]).finally(() => clearTimeout(timer));
}
