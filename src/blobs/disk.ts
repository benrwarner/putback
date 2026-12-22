import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { BlobDef, BlobStore } from '../core/adapters.js';
import { dataPath, explainFile, str } from '../storage/util.js';
import { checkKey, PROBE, typeFor, TYPE_SUFFIX } from './common.js';

class DiskBlobs implements BlobStore {
  constructor(private root: string) {}
  private path(key: string) { return join(this.root, checkKey(key)); }

  private async save(path: string, data: Uint8Array | string) {
    const tmp = `${path}~${randomUUID()}`;
    try {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(tmp, data);
      await rename(tmp, path);
    } catch (e) {
      await rm(tmp, { force: true }).catch(() => {});
      throw explainFile(e, this.root);
    }
  }
  async put(key: string, data: Uint8Array, contentType: string) {
    const path = this.path(key);
    if (contentType === typeFor(key)) await rm(path + TYPE_SUFFIX, { force: true });
    else await this.save(path + TYPE_SUFFIX, contentType);
    await this.save(path, data);
  }
  async get(key: string) {
    const path = this.path(key);
    const read = (p: string) => readFile(p).catch((e) => { if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(e.code)) return null; throw explainFile(e, p); });
    const data = await read(path);
    return data && { data: new Uint8Array(data), contentType: (await read(path + TYPE_SUFFIX))?.toString('utf8') ?? typeFor(key) };
  }
  async delete(key: string) {
    const path = this.path(key);
    try { await rm(path, { force: true }); await rm(path + TYPE_SUFFIX, { force: true }); } catch (e) { throw explainFile(e, path); }
  }
  async ping() { await this.put(PROBE, new Uint8Array([111, 107]), 'text/plain'); await this.delete(PROBE); }
}

export const disk: BlobDef = {
  id: 'disk', label: 'This machine', runs: 'local',
  description: 'A folder next to the inventory. Nothing else to run.',
  options: [{ key: 'path', label: 'Folder', type: 'text', default: 'files', placeholder: 'files', help: 'Kept in the data folder unless you give a full path. A mounted network share works too.' }],
  create: async (o, ctx) => new DiskBlobs(dataPath(str(o, 'path', 'files'), ctx.dataDir)),
};
