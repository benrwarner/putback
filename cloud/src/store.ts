/** The same inventory database as a self-hosted SQLite, kept inside one Durable Object. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { AppError } from '../../src/core/types';
import { SqlStore, type Query, type Row } from '../../src/storage/sql';
import { serial } from '../../src/storage/util';

/** Set while serving an account whose plan has lapsed: it may look and export, not change. */
export const readOnly = new AsyncLocalStorage<boolean>();
export const LAPSED = 'Your putback cloud plan is not active, so your inventory is read-only. You can still look at it and export it.';
export function mustBeWritable() {
  if (readOnly.getStore()) throw new AppError('feature_off', LAPSED);
}

export function durableStore(storage: DurableObjectStorage): SqlStore {
  const oneAtATime = serial();
  const q: Query = async (sql, params = []) => storage.sql.exec(sql, ...(params as SqlStorageValue[])).toArray() as Row[];
  return new SqlStore({
    dialect: 'sqlite',
    maxParams: 100,
    tx: async (mode, fn) => {
      if (mode === 'write') mustBeWritable();
      return oneAtATime(() => storage.transaction(() => fn(q)));
    },
    close: async () => {},
    retryable: () => false,
    explain: (e) => e,
  });
}
