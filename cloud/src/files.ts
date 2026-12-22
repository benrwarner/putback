/** Photos and 3D files in R2, under the account's own prefix, with a running total against its limit. */
import type { BlobStore } from '../../src/core/adapters';
import { AppError } from '../../src/core/types';
import { typeOf } from '../../src/server/files';
import { mustBeWritable } from './store';

export function r2Files(bucket: R2Bucket, sql: SqlStorage, account: () => string, limitMb: number): BlobStore {
  sql.exec('CREATE TABLE IF NOT EXISTS pbc_files (key TEXT PRIMARY KEY, size INTEGER NOT NULL)');
  const at = (key: string) => `accounts/${account()}/${key}`;
  return {
    async put(key, data, contentType) {
      mustBeWritable();
      const used = Number(sql.exec('SELECT COALESCE(SUM(size), 0) AS n FROM pbc_files WHERE key != ?', key).one()['n']);
      if (used + data.length > limitMb * 1024 * 1024) throw new AppError('invalid', `Your photos and 3D files have reached the ${limitMb} MB limit. Remove some, then try again.`);
      // Counted before it is sent, so uploads arriving together cannot all slip under the limit
      sql.exec('INSERT OR REPLACE INTO pbc_files (key, size) VALUES (?, ?)', key, data.length);
      try { await bucket.put(at(key), data, { httpMetadata: { contentType } }); } catch (e) { sql.exec('DELETE FROM pbc_files WHERE key = ?', key); throw e; }
    },
    async get(key) {
      const o = await bucket.get(at(key));
      return o ? { data: new Uint8Array(await o.arrayBuffer()), contentType: typeOf(key) } : null;
    },
    async delete(key) {
      await bucket.delete(at(key));
      sql.exec('DELETE FROM pbc_files WHERE key = ?', key);
    },
    async ping() {},
  };
}
