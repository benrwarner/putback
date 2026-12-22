/**
 * The whole inventory in one zip: inventory.json (the same file as the JSON backup), parts.csv for spreadsheets,
 * and every photo and 3D model under files/. Restoring it anywhere puts the pictures back too.
 */
import type { Unzipped, Zippable } from 'fflate';
import { AppError, type Snapshot } from '../core/types.js';
import { checkImage, checkModel, modelFormat, typeOf, validKey } from './files.js';
import type { Runtime } from './runtime.js';
import { checkSnapshot, parse, snapshot } from './schemas.js';

/** The zip is built and read in memory, so there is a ceiling a small server can survive. */
export const MAX_ZIP = 512 * 1024 * 1024;
const MB = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

export const fileKeys = (s: Snapshot) => [...new Set([...s.parts.flatMap((p) => [p.imageKey, p.model?.key]), ...s.projects.map((p) => p.imageKey), ...(s.mapUnits ?? []).map((u) => u.imageKey)].filter((k): k is string => !!k))];

/** An inventory somewhere: here, in the cloud, or unpacked from a zip. */
export interface Source { snapshot: Snapshot; file(key: string): Promise<Uint8Array | null> }

export async function here(rt: Runtime): Promise<Source> {
  return { snapshot: await rt.service.exportAll(), file: (key) => rt.withFiles(async (b) => (await b.get(key))?.data ?? null) };
}

export async function zipOf(rt: Runtime, from: Source): Promise<Uint8Array<ArrayBuffer>> {
  const { zipSync, strToU8 } = await import('fflate');
  const { toCsv } = await rt.load('importers');
  const s = from.snapshot;
  const views = s.parts.map((p) => {
    const inUse = s.allocations.filter((a) => a.partId === p.id).reduce((n, a) => n + a.quantity, 0);
    const reserved = (s.reservations ?? []).filter((r) => r.partId === p.id).reduce((n, r) => n + r.quantity, 0);
    return { ...p, inUse, reserved, available: p.quantity - inUse - reserved, status: 'ok' as const, projectIds: [] };
  });
  const zip: Zippable = { 'inventory.json': strToU8(JSON.stringify(s)), 'parts.csv': strToU8(toCsv(views)) };
  let size = 0;
  for (const key of fileKeys(s)) {
    const data = await from.file(key);
    if (!data) { rt.log.warn(`Not in the backup, because the file is gone: ${key}`); continue; }
    if ((size += data.length) > MAX_ZIP) throw new AppError('invalid', `The photos and 3D files add up to more than ${MB(MAX_ZIP)}, too much for one backup. Download the inventory alone and copy the file folder by hand.`);
    // Pictures and models are mostly compressed already
    zip[`files/${key}`] = [data, { level: 0 }];
  }
  return zipSync(zip) as Uint8Array<ArrayBuffer>;
}

export const exportZip = async (rt: Runtime) => zipOf(rt, await here(rt));

export const isZip = (d: Uint8Array) => d[0] === 0x50 && d[1] === 0x4b && d[2] === 0x03 && d[3] === 0x04;

/** Unpacks a backup and checks every file in it. Changes nothing. */
export async function openZip(data: Uint8Array): Promise<Source & { files: number; missing: number }> {
  const { unzipSync, strFromU8 } = await import('fflate');
  const bad = (m: string) => new AppError('invalid', `${m} Nothing was changed.`);
  let files: Unzipped, size = 0;
  try {
    files = unzipSync(data, { filter: (f) => {
      if (f.name !== 'inventory.json' && !f.name.startsWith('files/')) return false;
      if ((size += f.originalSize) > MAX_ZIP + 64 * 1024 * 1024) throw bad('That backup unpacks to more than putback can hold at once.');
      return true;
    } });
  } catch (e) { throw e instanceof AppError ? e : bad('That zip file is damaged.'); }
  if (!files['inventory.json']) throw bad('That zip file is not a putback backup.');
  let json: unknown;
  try { json = JSON.parse(strFromU8(files['inventory.json'])); } catch { throw bad('That zip file is damaged.'); }
  const s = checkSnapshot(parse(snapshot, json));

  const found = new Map<string, Uint8Array>();
  let missing = 0;
  for (const key of fileKeys(s)) {
    const f = files[`files/${key}`];
    if (!f) { missing++; continue; }
    checkFile(key, f, bad);
    found.set(key, f);
  }
  return { snapshot: s, file: async (key) => found.get(key) ?? null, files: found.size, missing };
}

/** A file must be what its name says before it is kept. */
export function checkFile(key: string, f: Uint8Array, bad: (m: string) => AppError) {
  if (!validKey(key)) throw bad('That backup holds a file name putback does not use.');
  if (key.startsWith('models/')) checkModel(f, modelFormat(key.slice(key.lastIndexOf('.') + 1))!);
  else if (typeOf(key) !== typeOf(`x.${checkImage(f)}`)) throw bad('A picture in that backup does not match its name.');
}

/** Replaces everything here. The files go in first, so a failure leaves the old inventory as it was. */
export async function replaceHere(rt: Runtime, from: Source) {
  const s = from.snapshot, old = fileKeys(await rt.service.exportAll());
  let files = 0, missing = 0;
  for (const key of fileKeys(s)) {
    const data = await from.file(key);
    if (!data) { missing++; continue; }
    await rt.withFiles((b) => b.put(key, data, typeOf(key)));
    files++;
  }
  await rt.service.restore(s);
  await rt.removeFiles(old);
  return { parts: s.parts.length, projects: s.projects.length, files, missing };
}

/** Replaces everything. Every file is checked before anything changes. */
export const restoreZip = async (rt: Runtime, data: Uint8Array) => replaceHere(rt, await openZip(data));
