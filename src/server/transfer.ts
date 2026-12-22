/**
 * Moving an inventory between this server and putback cloud, photos and 3D files included. The home server does
 * the work both ways, because the cloud cannot reach into a home network. Whatever is about to be replaced is
 * saved as a backup zip first, and the copy is counted before anything is switched over.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError, type Snapshot } from '../core/types.js';
import { checkFile, fileKeys, here, replaceHere, zipOf, type Source } from './backup.js';
import { typeOf } from './files.js';
import { homeHost } from './hosts.js';
import type { Runtime } from './runtime.js';
import { BIG, checkSnapshot, parse, snapshot } from './schemas.js';

export interface Target { url: string; token: string }
export interface Counts { parts: number; projects: number; files: number }

/** The hosted side reads a restore of at most this much. */
const CLOUD_RESTORE = BIG / 4;

const counts = (s: Snapshot): Counts => ({ parts: s.parts.length, projects: s.projects.length, files: fileKeys(s).length });
const empty = (s: Snapshot) => !s.parts.length && !s.projects.length && !s.movements.length && !s.mapUnits?.length;

async function cloud(rt: Runtime, to: Target) {
  const { cloudAddress } = await rt.load('cloud');
  const url = cloudAddress(to.url, homeHost), token = to.token.trim();
  const call = async (path: string, init: { method?: string; headers?: Record<string, string>; body?: Uint8Array<ArrayBuffer> | string } = {}) => {
    let r: Response;
    try {
      r = await fetch(`${url}/api/v1${path}`, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(120_000) });
    } catch { throw new AppError('unavailable', 'putback cloud cannot be reached. Check the address and your internet connection.'); }
    if (r.status === 401) throw new AppError('unavailable', 'putback cloud refused the access token. Make a new one on your account page.');
    return r;
  };
  const said = async (r: Response) => ((await r.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? `putback cloud answered ${r.status}.`;
  const read = async (): Promise<Source> => {
    const r = await call('/export.json');
    if (!r.ok) throw new AppError('unavailable', await said(r));
    const json = (await r.json().catch(() => null)) as { format?: string } | null;
    if (json?.format !== 'putback') throw new AppError('unavailable', 'That address did not answer like putback cloud.');
    return {
      snapshot: checkSnapshot(parse(snapshot, json)),
      file: async (key) => {
        const f = await call(`/files/${key}`);
        if (f.status === 404) return null;
        if (!f.ok) throw new AppError('unavailable', await said(f));
        return new Uint8Array(await f.arrayBuffer());
      },
    };
  };
  return {
    read,
    /** Replaces everything in the cloud. */
    async write(from: Source) {
      const body = JSON.stringify(from.snapshot);
      if (Buffer.byteLength(body) > CLOUD_RESTORE) throw new AppError('invalid', `This inventory and its history are larger than putback cloud accepts (${CLOUD_RESTORE / 1024 / 1024} MB). Nothing was changed.`);
      const r = await call('/restore', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      if (!r.ok) throw new AppError('unavailable', `${await said(r)} Nothing was changed.`);
      let missing = 0;
      for (const key of fileKeys(from.snapshot)) {
        const data = await from.file(key);
        if (!data) { missing++; continue; }
        checkFile(key, data, (m) => new AppError('invalid', m));
        const sent = await call(`/files/${key}`, { method: 'PUT', headers: { 'content-type': typeOf(key) }, body: data as Uint8Array<ArrayBuffer> });
        if (!sent.ok) throw new AppError('unavailable', `The parts are in the cloud, but not every photo and 3D file: ${await said(sent)} Your inventory here is unchanged. Try again.`);
      }
      // Every list in the inventory, so that one an older cloud does not know about is noticed
      const arrived = (await read()).snapshot as unknown as Record<string, unknown>;
      for (const [name, list] of Object.entries(from.snapshot)) {
        if (Array.isArray(list) && (arrived[name] as unknown[] | undefined)?.length !== list.length) throw new AppError('unavailable', `The copy in the cloud does not match: the ${name} differ. Your inventory here is unchanged.`);
      }
      return { ...counts(from.snapshot), missing };
    },
  };
}

/** Writes a zip of what is about to be replaced into the data folder, and says where. */
async function keep(rt: Runtime, from: Source): Promise<string | null> {
  if (empty(from.snapshot)) return null;
  const dir = join(rt.env.dataDir, 'backups');
  await mkdir(dir, { recursive: true });
  const file = join(dir, `before-move-${new Date().toISOString().replace(/[:.]/g, '-')}.zip`);
  await writeFile(file, await zipOf(rt, from), { mode: 0o600 });
  return file;
}

function connected(rt: Runtime): Target {
  if (!rt.cloud || !rt.config.cloud) throw new AppError('conflict', 'Connect to putback cloud first.');
  return rt.config.cloud;
}
const unlocked = (rt: Runtime) => {
  const by = rt.env.locked.get('cloud');
  if (by) throw new AppError('conflict', `The cloud connection is set by ${by}, so it cannot be changed here.`);
};

/** What a move would copy and what it would replace. */
export async function preview(rt: Runtime, to: Target | null) {
  const there = await (await cloud(rt, to ?? connected(rt))).read();
  return { here: to ? counts(await rt.service.exportAll()) : null, there: counts(there.snapshot) };
}

/** Copies this server's inventory over what is in the cloud, then connects to it. The one here is left as it is. */
export async function moveToCloud(rt: Runtime, to: Target) {
  unlocked(rt);
  if (rt.cloud) throw new AppError('conflict', 'This putback is already connected to putback cloud.');
  const c = await cloud(rt, to), mine = await here(rt);
  if (empty(mine.snapshot)) throw new AppError('conflict', 'There is nothing here to move. Use Connect instead.');
  const kept = await keep(rt, await c.read());
  const moved = await c.write(mine);
  await rt.connectCloud(to);
  return { ...moved, backup: kept };
}

/** Replaces what is in the cloud with a backup, from a putback that is connected to it. */
export async function restoreToCloud(rt: Runtime, from: Source) {
  const c = await cloud(rt, connected(rt));
  await keep(rt, await c.read());
  const done = await c.write(from);
  await rt.cloud!.sync();
  return done;
}

/** Copies the cloud inventory into this server's own storage and disconnects. The cloud keeps its copy. */
export async function bringHome(rt: Runtime) {
  unlocked(rt);
  const from = await (await cloud(rt, connected(rt))).read();
  // Everything comes down and is checked while still connected, so a dropped line changes nothing
  const files = new Map<string, Uint8Array>();
  for (const key of fileKeys(from.snapshot)) {
    const data = await from.file(key);
    if (!data) continue;
    checkFile(key, data, (m) => new AppError('unavailable', m));
    files.set(key, data);
  }
  const target = rt.config.cloud!;
  await rt.disconnectCloud();
  try {
    const kept = await keep(rt, await here(rt));
    const done = await replaceHere(rt, { snapshot: from.snapshot, file: async (k) => files.get(k) ?? null });
    return { ...done, backup: kept };
  } catch (e) {
    await rt.connectCloud(target).catch(() => {});
    throw e;
  }
}
