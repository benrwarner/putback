import type { BlobDef, BlobStore } from '../core/adapters.js';
import { disk } from './disk.js';
import { s3 } from './s3.js';
import { webdav } from './webdav.js';

export const BLOBS: BlobDef[] = [disk, s3, webdav];

/** Copies the files with these keys. Keys the source does not have are returned, not treated as a failure. */
export async function copyBlobs(from: BlobStore, to: BlobStore, keys: Iterable<string>): Promise<{ copied: number; missing: string[] }> {
  let copied = 0;
  const missing: string[] = [];
  for (const key of new Set(keys)) {
    const b = await from.get(key);
    if (!b) { missing.push(key); continue; }
    await to.put(key, b.data, b.contentType);
    copied++;
  }
  return { copied, missing };
}
