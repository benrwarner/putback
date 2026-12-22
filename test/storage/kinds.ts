import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { chownSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AdapterContext, Options, Store } from '../../src/core/adapters.js';
import { STORES } from '../../src/storage/index.js';

export const log = { info() {}, warn() {}, error() {} };
export const tempDir = () => mkdtempSync(join(tmpdir(), 'partwall-'));
export const openStore = async (id: string, options: Options, dataDir: string): Promise<Store> => STORES.find((s) => s.id === id)!.create(options, { dataDir, log } satisfies AdapterContext);

export interface Kind { name: string; id: string; options: Options; /** two processes may use it at once */ shared: boolean }

/**
 * Databases to run the suite against. SQLite, JSON and a libSQL file always run. Postgres runs when its programs are
 * installed. The rest need a server: point these at an EMPTY database, the tests erase everything in it.
 *   PARTWALL_TEST_POSTGRES_URL  PARTWALL_TEST_MYSQL_URL  PARTWALL_TEST_LIBSQL_URL (+ PARTWALL_TEST_LIBSQL_TOKEN)
 */
export function kinds(): Kind[] {
  const { PARTWALL_TEST_POSTGRES_URL: pg, PARTWALL_TEST_MYSQL_URL: my, PARTWALL_TEST_LIBSQL_URL: lib, PARTWALL_TEST_LIBSQL_TOKEN: token } = process.env;
  const url = pg ?? localPostgres()?.url;
  return [
    { name: 'sqlite', id: 'sqlite', options: {}, shared: true },
    { name: 'json', id: 'json', options: {}, shared: false },
    { name: 'libsql file', id: 'libsql', options: { url: 'libsql.db' }, shared: true },
    ...(url ? [{ name: 'postgres', id: 'postgres', options: { url }, shared: true }] : []),
    ...(my ? [{ name: 'mysql', id: 'mysql', options: { url: my }, shared: true }] : []),
    ...(lib ? [{ name: 'libsql server', id: 'libsql', options: { url: lib, authToken: token }, shared: true }] : []),
  ];
}

/* ---- a throwaway Postgres on port 55432 ---- */
export const PG_PORT = 55432;
function localPostgres(): { bin: string; url: string } | null {
  const root = '/usr/lib/postgresql';
  const bin = existsSync(root) ? readdirSync(root).map((v) => join(root, v, 'bin')).find((b) => existsSync(join(b, 'initdb'))) : undefined;
  if (!bin || (process.getuid?.() === 0 && !postgresUser())) return null;
  return { bin, url: `postgres://partwall:test%20pass@127.0.0.1:${PG_PORT}/partwall` };
}
/** Postgres refuses to run as root */
function postgresUser(): { uid: number; gid: number } | null {
  try { return { uid: Number(execFileSync('id', ['-u', 'postgres'], { stdio: ['ignore', 'pipe', 'ignore'] })), gid: Number(execFileSync('id', ['-g', 'postgres'], { stdio: ['ignore', 'pipe', 'ignore'] })) }; } catch { return null; }
}
const answers = (port: number) => new Promise<boolean>((done) => { const s = connect(port, '127.0.0.1', () => { s.destroy(); done(true); }).on('error', () => done(false)); });

export async function startPostgres(): Promise<(() => Promise<void>) | null> {
  const local = localPostgres();
  if (!local || process.env.PARTWALL_TEST_POSTGRES_URL) return null;
  if (await answers(PG_PORT)) throw new Error(`Port ${PG_PORT} is taken, so the test database cannot start.`);
  const as = process.getuid?.() === 0 ? postgresUser() : null;
  const dir = tempDir();
  if (as) chownSync(dir, as.uid, as.gid);
  const run = (cmd: string, args: string[]) => execFileSync(join(local.bin, cmd), args, { ...as, cwd: dir, stdio: 'pipe', env: { ...process.env, PGPASSWORD: 'super' } });
  const pw = join(dir, 'pw');
  execFileSync('sh', ['-c', `umask 077; printf super > '${pw}'`], { ...as, cwd: dir });
  run('initdb', ['-D', join(dir, 'db'), '-U', 'postgres', '-A', 'scram-sha-256', `--pwfile=${pw}`, '-E', 'UTF8', '--no-sync']);
  const server: ChildProcess = spawn(join(local.bin, 'postgres'), ['-D', join(dir, 'db'), '-p', String(PG_PORT), '-k', dir, '-c', 'listen_addresses=127.0.0.1', '-c', 'fsync=off'], { ...as, cwd: dir, stdio: 'ignore' });
  for (let n = 0; ; n++) {
    try { run('pg_isready', ['-h', '127.0.0.1', '-p', String(PG_PORT)]); break; } catch (e) { if (n > 100) throw e; await new Promise((r) => setTimeout(r, 100)); }
  }
  const sql = (q: string) => run('psql', ['-h', '127.0.0.1', '-p', String(PG_PORT), '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', q]);
  sql("CREATE ROLE partwall LOGIN PASSWORD 'test pass'");
  sql('CREATE DATABASE partwall OWNER partwall');
  return async () => {
    const gone = new Promise((r) => server.once('exit', r));
    server.kill('SIGINT');
    await gone;
    rmSync(dir, { recursive: true, force: true });
  };
}
