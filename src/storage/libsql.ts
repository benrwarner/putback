import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { InStatement } from '@libsql/client';
import type { StoreDef } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { SqlStore, type Query, type Row, type SqlDriver } from './sql.js';
import { explainSqlite } from './sqlite.js';
import { dataPath, explainNetwork, need, serial, str } from './util.js';

const busy = (e: unknown) => /SQLITE_BUSY|SQLITE_LOCKED/.test(`${(e as { code?: string })?.code} ${(e as Error)?.message}`);

async function libsqlDriver(rawUrl: string, authToken: string, dataDir: string): Promise<SqlDriver> {
  const local = !/^(libsql|https?|wss?):\/\//i.test(rawUrl);
  if (rawUrl.includes(':memory:')) throw new AppError('invalid', 'An in-memory database would forget everything. Give a file name or a server address.');
  const at = local ? dataPath(rawUrl, dataDir) : rawUrl.replace(/\/\/[^/@]*@/, '//').replace(/\?.*$/, '');
  const explain = (e: unknown): unknown => {
    if (local) return explainSqlite(e, at);
    const text = String((e as Error)?.message ?? '');
    if (/\b40[13]\b|unauthori[sz]ed|authenticat|jwt/i.test(text)) return new AppError('unavailable', `${at} did not accept the access token. Create a new one for this database and paste it in.`);
    if (/\b404\b/.test(text)) return new AppError('unavailable', `There is no database at ${at}. Check the address.`);
    return explainNetwork(e, { name: 'libSQL', at }) ?? (/HRANA_WEBSOCKET_ERROR/.test(String((e as { code?: string })?.code)) ? new AppError('unavailable', `Could not reach ${at}. Is the libSQL server running and listening on that address?`) : e);
  };
  const { createClient } = await import('@libsql/client');
  let client: ReturnType<typeof createClient>;
  try {
    if (local) mkdirSync(dirname(at), { recursive: true });
    client = createClient({ url: local ? `file:${at}` : rawUrl, authToken: authToken || undefined, intMode: 'number', timeout: 50 }); // see sqlite.ts for the short timeout
    if (local) await client.execute('PRAGMA journal_mode = WAL').catch((e) => { if (!busy(e)) throw e; /* another copy is doing it */ });
  } catch (e) { throw explain(e); }
  // Only one write transaction can be open anyway; waiting here avoids "database is locked" from the server
  const writes = serial();
  const run = async <T>(mode: 'read' | 'write', fn: (q: Query) => Promise<T>): Promise<T> => {
    const t = await client.transaction(mode).catch(async (e) => {
      // After "busy" the local driver leaves the statement open, and nothing on that connection can commit again
      if (local && busy(e)) await client.reconnect();
      throw e;
    });
    try {
      const out = await fn(async (sql, params = []) => (await t.execute({ sql, args: params } as InStatement)).rows as unknown as Row[]);
      await t.commit();
      return out;
    } finally { t.close(); /* rolls back if still open */ }
  };
  return {
    dialect: 'sqlite',
    tx: (mode, fn) => (mode === 'write' || local ? writes(() => run(mode, fn)) : run(mode, fn)),
    close: () => writes(async () => { client.close(); }),
    retryable: busy,
    explain,
  };
}

export const libsql: StoreDef = {
  id: 'libsql', label: 'libSQL / Turso', runs: 'cloud',
  description: 'SQLite over the network: Turso in the cloud, or your own sqld server.',
  options: [
    { key: 'url', label: 'Database address', type: 'text', required: true, placeholder: 'libsql://parts-you.turso.io', help: 'For your own sqld use http://address:8080. A plain file name keeps it on this machine.' },
    { key: 'authToken', label: 'Access token', type: 'secret', help: 'Turso: "turso db tokens create parts". Leave empty if your own server has no login.' },
  ],
  create: async (o, ctx) => new SqlStore(await libsqlDriver(need(o, 'url', 'Database address'), str(o, 'authToken'), ctx.dataDir)),
};
