import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { StoreDef } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { SqlStore, type Query, type SqlDriver } from './sql.js';
import { parseServer, serverFields, type Server } from './server.js';
import { explainNetwork, isConnectionError } from './util.js';

async function mysqlDriver(s: Server): Promise<SqlDriver> {
  const { createPool } = await import('mysql2/promise');
  const pool = createPool({
    ...(s.host.startsWith('/') ? { socketPath: s.host } : { host: s.host, port: s.port }),
    database: s.database, user: s.user, password: s.password, ssl: s.ssl || undefined,
    connectionLimit: 4, connectTimeout: 8000, idleTimeout: 30_000, enableKeepAlive: true, charset: 'utf8mb4_bin',
  });

  const begin = async (mode: 'read' | 'write'): Promise<PoolConnection> => {
    for (let n = 1; ; n++) {
      const c = await pool.getConnection();
      try {
        // Applies to the next transaction only
        await c.query(`SET TRANSACTION ISOLATION LEVEL ${mode === 'read' ? 'REPEATABLE READ' : 'READ COMMITTED'}`);
        await c.query(mode === 'read' ? 'START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY' : 'START TRANSACTION');
        return c;
      } catch (e) {
        c.destroy();
        if (n > 4 || !isConnectionError(e)) throw e;
      }
    }
  };

  return {
    dialect: 'mysql',
    async tx(mode, fn) {
      const c = await begin(mode);
      const q: Query = async (sql, params = []) => {
        // execute() sends values apart from the SQL; DDL and lock functions only work through query()
        const [rows] = params.length ? await c.execute<RowDataPacket[] | ResultSetHeader>(sql, params as string[]) : await c.query<RowDataPacket[] | ResultSetHeader>(sql);
        return Array.isArray(rows) ? rows : [];
      };
      let broken = false;
      try {
        const out = await fn(q);
        await c.query('COMMIT');
        return out;
      } catch (e) {
        broken = isConnectionError(e);
        if (!broken) await c.query('ROLLBACK').catch(() => { broken = true; });
        throw e;
      } finally { if (broken) c.destroy(); else c.release(); }
    },
    close: () => pool.end(),
    retryable: (e) => ['ER_LOCK_DEADLOCK', 'ER_CHECKREAD'].includes(String((e as { code?: string })?.code)),
    explain(e) {
      const code = String((e as { code?: string })?.code ?? '');
      const say = (m: string) => new AppError('unavailable', m);
      if (code === 'ER_ACCESS_DENIED_ERROR') return say(`MySQL at ${s.at} did not accept user "${s.user}" with that password. The user must also be allowed in from this machine ('${s.user}'@'%').`);
      if (code === 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED') return say(`MySQL at ${s.at} only takes this password over an encrypted connection. Set "Encryption (SSL)" to "On, any certificate"; MySQL 8 has that ready by default.`);
      if (code === 'ER_HOST_NOT_PRIVILEGED') return say(`MySQL at ${s.at} does not accept connections from this machine. Allow the user from '%' or this address.`);
      if (code === 'ER_BAD_DB_ERROR') return say(`MySQL at ${s.at} has no database called "${s.database}". Create it first: CREATE DATABASE ${s.database};`);
      if (code === 'ER_DBACCESS_DENIED_ERROR' || code === 'ER_TABLEACCESS_DENIED_ERROR') return say(`User "${s.user}" may not use the database "${s.database}". Grant it all rights on that database.`);
      if (code === 'ER_CON_COUNT_ERROR') return say(`MySQL at ${s.at} has no free connections. Raise max_connections or close other apps.`);
      if (code === 'ER_LOCK_WAIT_TIMEOUT') return say('Another program is holding a lock on the inventory in MySQL. Try again in a moment.');
      return explainNetwork(e, { name: 'MySQL or MariaDB', at: s.at }) ?? e;
    },
  };
}

export const mysql: StoreDef = {
  id: 'mysql', label: 'MySQL or MariaDB', runs: 'self-hosted',
  description: 'A MySQL or MariaDB server you already run.',
  options: serverFields('MySQL or MariaDB', 'mysql', 3306, 'Everything in one line.'),
  create: async (o) => new SqlStore(await mysqlDriver(parseServer(o, { port: 3306, schemes: /^(mysql|mariadb):$/, name: 'MySQL' }))),
};
