import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { StoreDef, StoreTx } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { MemoryStore, type MemoryState } from './memory.js';
import { dataPath, explainFile, serial, str } from './util.js';

const BEAT = 10_000;
/** Older than any plausible clock difference between two machines */
const ANCIENT = 3_600_000;
const here = new Set<string>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * `<file>.lock` names its owner and is touched every 10 s. A dead process id on this machine frees it at once. Otherwise
 * (another machine, a replaced container, a reused process id) we watch whether the heartbeat still moves.
 */
class FileLock {
  private token = '';
  private timer?: NodeJS.Timeout;
  constructor(private path: string, private file: string, private dead: number) {}
  private async read() { try { return { ...JSON.parse(await readFile(this.path, 'utf8')) as { token?: string; pid?: number; host?: string }, beat: (await stat(this.path)).mtimeMs }; } catch (e) { return (e as { code?: string }).code === 'ENOENT' ? null : { beat: await stat(this.path).then((s) => s.mtimeMs, () => 0) }; } }

  private abandoned(o: { pid?: number; host?: string; beat: number }) {
    if (Date.now() - o.beat > ANCIENT) return true;
    if (o.host !== hostname() || !o.pid) return false;
    if (o.pid === process.pid) return !here.has(this.path);
    try { process.kill(o.pid, 0); return false; } catch (e) { return (e as { code?: string }).code === 'ESRCH'; }
  }

  async acquire() {
    const taken = () => new AppError('conflict', `Another putback is already using ${this.file}. Stop it first, or give this one its own file.`);
    if (here.has(this.path)) throw taken();
    const token = randomUUID();
    let first: { beat: number; at: number } | undefined;
    for (;;) {
      try {
        await writeFile(this.path, JSON.stringify({ token, pid: process.pid, host: hostname() }), { flag: 'wx' });
        break;
      } catch (e) { if ((e as { code?: string }).code !== 'EEXIST') throw e; }
      const owner = await this.read();
      if (!owner) continue;
      if (first && owner.beat !== first.beat) throw taken();
      if (this.abandoned(owner) || (first && Date.now() - first.at > this.dead)) { await rm(this.path, { force: true }); first = undefined; continue; }
      first ??= { beat: owner.beat, at: Date.now() };
      await sleep(500);
    }
    this.token = token;
    here.add(this.path);
    this.timer = setInterval(() => { const t = new Date(); utimes(this.path, t, t).catch(() => {}); }, BEAT);
    this.timer.unref();
  }
  /** Asleep for longer than the heartbeat allows (a suspended laptop), another copy may have taken over. */
  async check() {
    const owner = await this.read();
    if (!owner) await writeFile(this.path, JSON.stringify({ token: this.token, pid: process.pid, host: hostname() }), { flag: 'wx' });
    else if (!('token' in owner) || owner.token !== this.token) throw new AppError('conflict', `Another putback has taken over ${this.file}. Nothing was saved. Restart this one to use the file again.`);
  }
  async release() {
    if (!this.token) return;
    clearInterval(this.timer);
    const owner = await this.read();
    if (owner && 'token' in owner && owner.token === this.token) await rm(this.path, { force: true });
    here.delete(this.path);
    this.token = '';
  }
}

export class JsonStore extends MemoryStore {
  private lock: FileLock;
  private ready = false;
  /** mtime and size of the file as we last read or wrote it */
  private seen = '';
  private inOrder = serial();
  /** `dead`: how long a heartbeat must stand still before its owner counts as gone (ms) */
  constructor(private path: string, dead = 35_000) { super(); this.lock = new FileLock(`${path}.lock`, path, dead); }

  override init() {
    return this.inOrder(async () => {
      if (this.ready) return;
      try {
        await mkdir(dirname(this.path), { recursive: true });
        await this.lock.acquire();
        try {
          await this.refresh();
          if (!this.seen) await this.commit(this.state);
        } catch (e) { await this.lock.release(); throw e; }
        this.ready = true;
      } catch (e) { throw explainFile(e, this.path); }
    });
  }
  override close() { return this.inOrder(async () => { this.ready = false; await this.lock.release(); }); }

  /** Must not need the lock: the setup screen tests a store before using it */
  override async ping() {
    const probe = join(dirname(this.path), `.putback-${randomUUID()}.tmp`);
    try {
      await mkdir(dirname(this.path), { recursive: true });
      await writeFile(probe, '');
      await rm(probe);
      if (!this.ready && (await this.stamp())) parse(await readFile(this.path, 'utf8'), this.path);
    } catch (e) { throw explainFile(e, this.path); }
  }

  override tx<T>(fn: (t: StoreTx) => Promise<T>, opts: { readonly?: boolean } = {}): Promise<T> {
    return this.inOrder(async () => {
      if (!this.ready) throw new AppError('unavailable', `${this.path} is not open.`);
      try { await this.refresh(); } catch (e) { throw explainFile(e, this.path); }
      return super.tx(fn, opts);
    });
  }

  private async stamp() { try { const s = await stat(this.path); return `${s.mtimeMs}:${s.size}:${s.ino}`; } catch (e) { if ((e as { code?: string }).code === 'ENOENT') return ''; throw e; } }
  /** Picks up edits made by Git, Syncthing or a text editor, so the next save does not undo them. */
  private async refresh() {
    const now = await this.stamp();
    if (!now || now === this.seen) return;
    this.state = parse(await readFile(this.path, 'utf8'), this.path);
    this.seen = now;
  }

  protected override async commit(s: MemoryState) {
    // Movements are kept oldest first, so new ones are added at the end and a diff stays short
    const text = `${JSON.stringify({ format: 'putback', version: 1, parts: [...s.parts.values()], projects: [...s.projects.values()], allocations: [...s.allocations.values()], reservations: [...s.reservations.values()], movements: s.movements, ...(s.mapUnits.size && { mapUnits: [...s.mapUnits.values()] }) }, null, 2)}\n`;
    const tmp = join(dirname(this.path), `.${basename(this.path)}.${process.pid}.tmp`);
    try {
      await this.lock.check();
      const f = await open(tmp, 'w');
      try { await f.writeFile(text); await f.sync(); } finally { await f.close(); }
      await rename(tmp, this.path);
      this.seen = await this.stamp();
      // So the rename itself survives a power cut; not every file system supports it
      await open(dirname(this.path), 'r').then(async (d) => { try { await d.sync(); } finally { await d.close(); } }).catch(() => {});
    } catch (e) {
      await rm(tmp, { force: true }).catch(() => {});
      throw explainFile(e, this.path);
    }
  }
}

function parse(text: string, path: string): MemoryState {
  const bad = (why: string) => new AppError('unavailable', `${path} ${why} putback left it untouched.`);
  if (/^(<{7}|>{7}) /m.test(text)) throw bad('contains a Git merge conflict. Resolve it, then try again.');
  let d: Record<string, unknown>;
  try { d = JSON.parse(text); } catch (e) { throw bad(`is not readable (${(e as Error).message}). Fix the file or restore an earlier version.`); }
  if (d?.format !== 'putback') throw bad('is not a putback file. Pick another path.');
  if (d.version !== 1) throw bad('was written by a newer putback. Update this one first.');
  const list = <T>(k: string) => {
    const v = d[k] ?? [];
    if (!Array.isArray(v) || v.some((x) => typeof x?.id !== 'string')) throw bad(`has a damaged "${k}" list. Fix the file or restore an earlier version.`);
    return v as (T & { id: string })[];
  };
  const map = <T>(k: string) => new Map(list<T>(k).map((x) => [x.id, x as T]));
  return { parts: map('parts'), projects: map('projects'), allocations: map('allocations'), reservations: d.reservations === undefined ? new Map() : map('reservations'), movements: list('movements'), mapUnits: d.mapUnits === undefined ? new Map() : map('mapUnits') } as MemoryState;
}

export const json: StoreDef = {
  id: 'json', label: 'Plain file', runs: 'local',
  description: 'One readable JSON file, easy to keep in Git or Syncthing. Good up to a few thousand parts.',
  options: [{ key: 'path', label: 'File', type: 'text', default: 'putback.json', placeholder: 'putback.json', help: 'Kept in the data folder unless you give a full path. Have Git or Syncthing ignore *.lock and *.tmp next to it.' }],
  create: async (o, ctx) => new JsonStore(dataPath(str(o, 'path', 'putback.json'), ctx.dataDir)),
};
