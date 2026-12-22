import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { StoreDef } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { SqlStore, type Query, type SqlDriver } from './sql.js';
import { dataPath, explainFile, serial, str } from './util.js';

/** Shared with the libSQL adapter, which reports the same codes */
export function explainSqlite(e: unknown, path: string): unknown {
  const code = String((e as { code?: string })?.code ?? '');
  const say = (m: string) => new AppError('unavailable', m);
  if (code.startsWith('SQLITE_CANTOPEN')) return say(`Could not open ${path}. Check that the folder exists and Partwall may write to it.`);
  if (code.startsWith('SQLITE_READONLY')) return say(`${path} is read-only. Give Partwall write access to the file and its folder.`);
  if (code.startsWith('SQLITE_NOTADB')) return say(`${path} is not a SQLite database. Pick another file.`);
  if (code.startsWith('SQLITE_CORRUPT')) return say(`${path} is damaged. Restore a backup, or pick another file.`);
  if (code.startsWith('SQLITE_FULL')) return say(`The disk holding ${path} is full. Free some space and try again.`);
  if (code.startsWith('SQLITE_IOERR')) return say(`Reading or writing ${path} failed. Check the disk. SQLite does not work well on network shares.`);
  if (code.startsWith('SQLITE_BUSY')) return say(`Another program is holding ${path} open for writing. Close it and try again.`);
  return explainFile(e, path);
}

async function sqliteDriver(path: string): Promise<SqlDriver> {
  const { default: Database } = await import('better-sqlite3');
  const explain = (e: unknown) => explainSqlite(e, path);
  let db: InstanceType<typeof Database>;
  try {
    mkdirSync(dirname(path), { recursive: true });
    db = new Database(path, { timeout: 5000 });
    db.pragma('journal_mode = WAL');
    // A Pi loses power without warning: do not lose the last change to it
    db.pragma('synchronous = FULL');
    // SQLite waits by blocking the whole process, so wait only briefly; SqlStore tries again without blocking
    db.pragma('busy_timeout = 50');
  } catch (e) { throw explain(e); }
  const oneAtATime = serial();
  const q: Query = async (sql, params = []) => {
    const s = db.prepare(sql);
    if (s.reader) return s.all(params) as Record<string, unknown>[];
    s.run(params);
    return [];
  };
  return {
    dialect: 'sqlite',
    tx: (mode, fn) => oneAtATime(async () => {
      db.exec(mode === 'write' ? 'BEGIN IMMEDIATE' : 'BEGIN');
      try {
        const out = await fn(q);
        db.exec('COMMIT');
        return out;
      } catch (e) {
        if (db.inTransaction) db.exec('ROLLBACK');
        throw e;
      }
    }),
    close: () => oneAtATime(async () => { db.close(); }),
    retryable: (e) => String((e as { code?: string })?.code ?? '').startsWith('SQLITE_BUSY'),
    explain,
  };
}

export const sqlite: StoreDef = {
  id: 'sqlite', label: 'SQLite', runs: 'local',
  description: 'One file in the data folder. Nothing else to run. Best choice for one Partwall.',
  options: [{ key: 'path', label: 'Database file', type: 'text', default: 'partwall.db', placeholder: 'partwall.db', help: 'Kept in the data folder unless you give a full path. Use a local disk, not a network share.' }],
  create: async (o, ctx) => new SqlStore(await sqliteDriver(dataPath(str(o, 'path', 'partwall.db'), ctx.dataDir))),
};
