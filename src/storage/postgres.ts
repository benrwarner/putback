import type { PoolClient } from 'pg';
import type { StoreDef, Logger } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { SqlStore, type Query, type SqlDriver } from './sql.js';
import { parseServer, serverFields, type Server } from './server.js';
import { explainNetwork, isConnectionError } from './util.js';

async function postgresDriver(s: Server, log: Logger): Promise<SqlDriver> {
  const { default: pg } = await import('pg');
  // Nothing here may rely on the session: behind PgBouncer, Supavisor or Neon's pooler each transaction can land on another
  // one. So no named statements, no SET outside a transaction, and no startup options such as statement_timeout.
  const pool = new pg.Pool({
    host: s.host, port: s.port, database: s.database, user: s.user, password: s.password, ssl: s.ssl, options: s.params.get('options') ?? undefined,
    max: 4, connectionTimeoutMillis: 8000, idleTimeoutMillis: 30_000, query_timeout: 30_000, keepAlive: true,
  });
  // Without a listener, a database restart would take Partwall down with it
  pool.on('error', (e) => log.warn(`Postgres closed an idle connection: ${e.message}`));
  const quiet = () => {};

  const begin = async (mode: 'read' | 'write'): Promise<PoolClient> => {
    for (let n = 1; ; n++) {
      const c = await pool.connect();
      c.on('error', quiet);
      try {
        await c.query(mode === 'read' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : "BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE; SET LOCAL lock_timeout = '15s'");
        return c;
      } catch (e) {
        c.off('error', quiet);
        c.release(true);
        // A pooled connection may have died while idle (Neon goes to sleep); nothing has run yet, so take a new one
        if (n > 4 || !isConnectionError(e)) throw e;
      }
    }
  };

  return {
    dialect: 'postgres',
    async tx(mode, fn) {
      const c = await begin(mode);
      const q: Query = async (sql, params = []) => {
        let n = 0;
        // Postgres text cannot hold a zero character
        return (await c.query(sql.replace(/\?/g, () => `$${++n}`), params.map((p) => (typeof p === 'string' ? p.replaceAll('\0', '') : p)))).rows;
      };
      let broken = false;
      try {
        const out = await fn(q);
        if ((await c.query('COMMIT')).command === 'ROLLBACK') throw new AppError('unavailable', 'The change could not be saved. Try again.');
        return out;
      } catch (e) {
        broken = isConnectionError(e);
        if (!broken) await c.query('ROLLBACK').catch(() => { broken = true; });
        throw e;
      } finally {
        c.off('error', quiet);
        c.release(broken);
      }
    },
    close: () => pool.end(),
    retryable: (e) => ['40001', '40P01'].includes(String((e as { code?: string })?.code)),
    explain(e) {
      const code = String((e as { code?: string })?.code ?? '');
      const say = (m: string) => new AppError('unavailable', m);
      const text = String((e as Error)?.message ?? '');
      // Poolers answer with their own words instead of the Postgres codes
      if (/tenant or user not found/i.test(text)) return say(`The pooler at ${s.at} does not know user "${s.user}". On Supabase the name looks like postgres.your-project-ref; copy it from the Connect screen.`);
      if (code === '28P01' || /SASL authentication failed|password authentication failed/.test(text)) return say(`Postgres at ${s.at} did not accept the password for user "${s.user}".`);
      if (code === '28000') return say(`Postgres at ${s.at} does not let user "${s.user}" in from this machine. Check pg_hba.conf, or turn SSL on.`);
      if (code === '3D000' || /no such database/.test(text)) return say(`Postgres at ${s.at} has no database called "${s.database}". Create it first: CREATE DATABASE ${s.database};`);
      if (code === '42501') return say(`User "${s.user}" may not create or change tables in "${s.database}". Make it the owner of that database.`);
      if (code === '53300') return say(`Postgres at ${s.at} has no free connections. Raise max_connections or close other apps.`);
      if (code === '57P03') return say(`Postgres at ${s.at} is still starting up. Try again in a moment.`);
      if (code === '55P03') return say('Another program is holding a lock on the inventory in Postgres. Try again in a moment.');
      if (code === '53100') return say(`The disk of the Postgres server at ${s.at} is full.`);
      if (/Query read timeout/.test(text)) return say(`Postgres at ${s.at} took too long to answer. Try again.`);
      if (/received invalid response/.test(text)) return say(`Something answers at ${s.at}, but it is not Postgres. Check the port.`);
      const hint = /^db\..*\.supabase\.co$/.test(s.host) ? 'Supabase\'s direct address needs IPv6: use the "pooler" address from the Connect screen instead.' : undefined;
      return explainNetwork(e, { name: 'Postgres', at: s.at, hint }) ?? e;
    },
  };
}

export const postgres: StoreDef = {
  id: 'postgres', label: 'Postgres', runs: 'self-hosted',
  description: 'Your own Postgres server, or a hosted one such as Supabase or Neon.',
  options: serverFields('Postgres', 'postgres', 5432, 'Supabase and Neon show this under "Connect"; their pooled address works.'),
  create: async (o, ctx) => new SqlStore(await postgresDriver(parseServer(o, { port: 5432, schemes: /^postgres(ql)?:$/, name: 'Postgres' }), ctx.log)),
};
